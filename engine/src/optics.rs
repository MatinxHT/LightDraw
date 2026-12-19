// SPDX-License-Identifier: GPL-3.0-only

//! Geometric ray tracing in millimetres. Spectral components share a path until
//! they encounter a dispersive surface, so an undispersed beam is drawn once.

use crate::{Dispersion, Element, Kind, Point};
use std::collections::VecDeque;

mod bvh;
#[cfg(test)]
mod tests;

const EPSILON: f64 = 1e-7;
const OPEN_RAY_LENGTH: f64 = 2400.0;
const MAX_INTERACTIONS: u8 = 12;
const MAX_SEGMENTS: usize = 100_000;
const MAX_INTERSECTION_TESTS: usize = 16_000_000;
// Below these sizes a linear scan costs less than building and traversing an index.
const INDEX_SURFACES: usize = 64;
const INDEX_RAYS: usize = 96;
const STRIDE: usize = 6;
const COMPONENTS: [f64; 3] = [450.0, 550.0, 650.0];

#[derive(Clone, Copy)]
enum Spectrum {
    Mono(f64),
    Composite,
}

impl Spectrum {
    fn display_wavelength(self) -> f64 {
        match self {
            Self::Mono(wavelength) => wavelength,
            Self::Composite => 580.0,
        }
    }
}

#[derive(Clone, Copy)]
struct Ray {
    origin: Point,
    direction: Point,
    spectrum: Spectrum,
    intensity: f64,
    depth: u8,
}

enum Shape {
    Line {
        midpoint: Point,
        tangent: Point,
        half_length: f64,
    },
    Circle,
    Arc {
        radius: f64,
        axis: Point,
        min_cos: f64,
    },
}

struct Surface<'a> {
    element: &'a Element,
    shape: Shape,
}

struct Hit<'a> {
    element: &'a Element,
    distance: f64,
    tangent: Point,
}

// Files store elements in separate arrays. Keep the original hit precedence
// so saving and loading a scene with touching surfaces cannot change its rays.
fn precedence(kind: Kind) -> u8 {
    match kind {
        Kind::Mirror => 0,
        Kind::ConcaveMirror => 1,
        Kind::ConvexMirror => 2,
        Kind::ConvexLens | Kind::ConcaveLens => 3,
        Kind::Screen => 4,
        Kind::Aperture => 5,
        Kind::Grating => 6,
        Kind::ConcaveGrating => 7,
        Kind::Splitter => 8,
        Kind::CircleBlocker => 9,
        Kind::TransmissionGrating => 10,
        Kind::CircleGlass => 11,
        Kind::Prism => 12,
        Kind::Slab => 13,
        _ => unreachable!("only surfaces can intersect rays"),
    }
}

fn compare_hits(a: &Hit<'_>, b: &Hit<'_>) -> std::cmp::Ordering {
    a.distance
        .total_cmp(&b.distance)
        .then_with(|| precedence(a.element.kind).cmp(&precedence(b.element.kind)))
}

fn nearest_linear<'a>(surfaces: &[Surface<'a>], ray: &Ray) -> Option<Hit<'a>> {
    let mut nearest = None;
    let mut distance = f64::MAX;
    for surface in surfaces {
        if let Some(hit) = surface.intersect(ray, distance)
            && nearest
                .as_ref()
                .is_none_or(|previous| compare_hits(&hit, previous).is_lt())
        {
            distance = hit.distance;
            nearest = Some(hit);
        }
    }
    nearest
}

impl<'a> Surface<'a> {
    fn collect(elements: &'a [Element]) -> Vec<Self> {
        let mut surfaces = Vec::with_capacity(elements.len());
        for element in elements.iter().filter(|e| !e.hidden) {
            let a = element.a;
            let b = element.b;
            // Walk closed boundaries in positive angular order so that
            // tangent.perp() always points into the glass.
            let mut polygon = |vertices: &[Point]| {
                let mut previous = vertices[vertices.len() - 1];
                for &vertex in vertices {
                    surfaces.extend(Self::edge(element, previous, vertex));
                    previous = vertex;
                }
            };
            match element.kind {
                Kind::Prism => {
                    let tip = Point::angle(element.angle.to_radians()) * element.radius;
                    let side = tip.perp() * (3_f64.sqrt() / 2.);
                    polygon(&[a + tip, a - tip / 2. + side, a - tip / 2. - side]);
                }
                Kind::Slab => {
                    let offset = (b - a).normalized().perp() * (element.thickness / 2.);
                    polygon(&[a - offset, b - offset, b + offset, a + offset]);
                }
                Kind::CircleGlass | Kind::CircleBlocker => {
                    surfaces.push(Self {
                        element,
                        shape: Shape::Circle,
                    });
                }
                _ => surfaces.extend(Self::edge(element, a, b)),
            }
        }
        surfaces
    }

    fn edge(element: &'a Element, a: Point, b: Point) -> Option<Self> {
        let edge = b - a;
        let length = edge.length();
        if length <= EPSILON {
            return None;
        }
        let shape = match element.kind {
            Kind::ConcaveMirror | Kind::ConvexMirror | Kind::ConcaveGrating => {
                let half_angle = element.arc.abs().clamp(1.0, 359.9).to_radians() / 2.0;
                Shape::Arc {
                    radius: length,
                    axis: -edge / length,
                    min_cos: (half_angle + 1e-10).cos(),
                }
            }
            Kind::Mirror
            | Kind::Splitter
            | Kind::ConvexLens
            | Kind::ConcaveLens
            | Kind::Grating
            | Kind::TransmissionGrating
            | Kind::Prism
            | Kind::Slab
            | Kind::Screen
            | Kind::Aperture => Shape::Line {
                midpoint: (a + b) / 2.0,
                tangent: edge / length,
                half_length: length / 2.0,
            },
            _ => return None,
        };
        Some(Self { element, shape })
    }

    // Keep the line fast path in the BVH leaf loop even with the curved
    // branches present. This avoids a Wasm call for each candidate.
    #[inline(always)]
    fn intersect(&self, ray: &Ray, far: f64) -> Option<Hit<'a>> {
        let element = self.element;
        let (distance, tangent) = match self.shape {
            Shape::Line {
                midpoint,
                tangent,
                half_length,
            } => {
                let denom = ray.direction.cross(tangent);
                if denom.abs() <= 1e-12 {
                    return None;
                }
                let delta = midpoint - ray.origin;
                let distance = delta.cross(tangent) / denom;
                if distance <= EPSILON || distance > far {
                    return None;
                }
                let offset = (delta.cross(ray.direction) / denom).abs();
                if offset > half_length + EPSILON {
                    return None;
                }
                if element.kind == Kind::Aperture && offset <= element.opening / 2.0 + EPSILON {
                    return None;
                }
                (distance, tangent)
            }
            Shape::Circle => {
                let to_center = element.a - ray.origin;
                let chord_squared = element.radius.powi(2) - to_center.cross(ray.direction).powi(2);
                // A tangent does not cross the boundary.
                if chord_squared <= (EPSILON * element.radius).powi(2) {
                    return None;
                }
                let half = chord_squared.sqrt();
                let along = to_center.dot(ray.direction);
                let near = along - half;
                let distance = if near > EPSILON { near } else { along + half };
                if distance <= EPSILON || distance > far {
                    return None;
                }
                let radial = (ray.direction * distance - to_center).normalized();
                (distance, radial.perp())
            }
            Shape::Arc {
                radius,
                axis,
                min_cos,
            } => {
                let to_center = element.b - ray.origin;
                let perpendicular = to_center.cross(ray.direction);
                // The near root is front-facing for a convex mirror. Only the
                // far root can reflect a ray from the inside of a concave one.
                let chord_squared = radius * radius - perpendicular * perpendicular;
                if chord_squared <= (EPSILON * radius).powi(2) {
                    return None;
                }
                let half_chord = chord_squared.sqrt();
                let distance = to_center.dot(ray.direction)
                    + if element.kind == Kind::ConvexMirror {
                        -half_chord
                    } else {
                        half_chord
                    };
                if distance <= EPSILON || distance > far {
                    return None;
                }
                let radial = (ray.direction * distance - to_center).normalized();
                if radial.dot(axis) < min_cos {
                    return None;
                }
                (distance, radial.perp())
            }
        };
        Some(Hit {
            element,
            distance,
            tangent,
        })
    }
}

/// Change slope at a thin lens using the optical axis pointing along the
/// incident beam. The height is signed relative to the centre of the lens.
fn refract(
    direction: Point,
    position: Point,
    tangent: Point,
    lens: &Element,
    wavelength: f64,
) -> Point {
    let mut axis = tangent.perp();
    if direction.dot(axis) < 0.0 {
        axis = -axis;
    }
    let slope = direction.dot(tangent) / direction.dot(axis).max(1e-9);
    let height = (position - (lens.a + lens.b) / 2.0).dot(tangent);
    let strength = match lens.dispersion {
        Dispersion::None => 0.0,
        Dispersion::Normal => 0.05,
        Dispersion::Anomalous => -0.05,
    } * f64::from(lens.level.min(10));
    let shift = ((wavelength - 550.0) / 100.0).clamp(-1.0, 1.0);
    let focal = (lens.focal.abs().max(1.0) * (1.0 + strength * shift)).max(1.0);
    let bend = if lens.kind == Kind::ConvexLens {
        -height
    } else {
        height
    } / focal;
    (axis + tangent * (slope + bend)).normalized()
}

/// Snell's law at an air/glass boundary. The sign of the normal
/// component also handles sources placed directly inside a solid.
fn glass_direction(direction: Point, tangent: Point, glass: &Element, wavelength: f64) -> Point {
    // Two-term Cauchy model anchored at 550 nm. B is in µm².
    let sign = match glass.dispersion {
        Dispersion::None => 0.,
        Dispersion::Normal => 1.,
        Dispersion::Anomalous => -1.,
    };
    let b = sign * 0.002 * f64::from(glass.level.min(10));
    let lambda = wavelength.clamp(380., 780.) / 1000.;
    let n = (glass.refractive_index + b * (1. / lambda.powi(2) - 1. / 0.55_f64.powi(2))).max(1.);
    let inward = tangent.perp();
    let entering = direction.dot(inward) > 0.;
    let sin = direction.dot(tangent) * if entering { 1. / n } else { n };
    if sin.abs() > 1. {
        return direction.reflect(inward).normalized();
    }
    let normal = if entering { inward } else { -inward };
    tangent * sin + normal * (1. - sin * sin).sqrt()
}

fn interact(ray: Ray, hit: Hit<'_>, position: Point, mut emit: impl FnMut(Point, Spectrum, f64)) {
    let element = hit.element;
    let tangent = hit.tangent;
    let normal = tangent.perp();
    let reflected = || ray.direction.reflect(normal).normalized();
    match element.kind {
        Kind::Mirror | Kind::ConcaveMirror | Kind::ConvexMirror => {
            emit(reflected(), ray.spectrum, 1.0);
        }
        Kind::Splitter => {
            let transmitted = element.transmission.clamp(0., 1.);
            if transmitted < 1. {
                emit(reflected(), ray.spectrum, 1. - transmitted);
            }
            if transmitted > 0. {
                emit(ray.direction, ray.spectrum, transmitted);
            }
        }
        Kind::ConvexLens | Kind::ConcaveLens | Kind::CircleGlass | Kind::Prism | Kind::Slab => {
            let through = |wavelength| match element.kind {
                Kind::ConvexLens | Kind::ConcaveLens => {
                    refract(ray.direction, position, tangent, element, wavelength)
                }
                _ => glass_direction(ray.direction, tangent, element, wavelength),
            };
            if matches!(ray.spectrum, Spectrum::Composite)
                && element.dispersion != Dispersion::None
                && element.level > 0
            {
                for wavelength in COMPONENTS {
                    emit(through(wavelength), Spectrum::Mono(wavelength), 1.0);
                }
            } else {
                emit(
                    through(ray.spectrum.display_wavelength()),
                    ray.spectrum,
                    1.0,
                );
            }
        }
        Kind::Grating | Kind::ConcaveGrating | Kind::TransmissionGrating => {
            // Order zero preserves the spectrum.
            // Non-zero orders use the local tangent, even on a curved grating.
            let zero = if element.kind == Kind::TransmissionGrating {
                ray.direction
            } else {
                reflected()
            };
            emit(zero, ray.spectrum, 0.9);
            let incident = ray.direction.dot(tangent);
            let outgoing = if zero.dot(normal) >= 0. {
                normal
            } else {
                -normal
            };
            let mut diffract = |wavelength| {
                let step = wavelength * 1e-6 * element.grooves;
                for order in [-3_i32, -2, -1, 1, 2, 3] {
                    let sin_beta: f64 = incident + f64::from(order) * step;
                    if sin_beta.abs() > 1.0 + 1e-12 {
                        continue; // evanescent order
                    }
                    let sin_beta = sin_beta.clamp(-1.0, 1.0);
                    let cos_beta = (1.0 - sin_beta * sin_beta).sqrt();
                    let factor = [0.0, 0.5, 0.25, 0.1][order.unsigned_abs() as usize];
                    emit(
                        tangent * sin_beta + outgoing * cos_beta,
                        Spectrum::Mono(wavelength),
                        factor,
                    );
                }
            };
            match ray.spectrum {
                Spectrum::Mono(wavelength) => diffract(wavelength),
                Spectrum::Composite => COMPONENTS.into_iter().for_each(diffract),
            }
        }
        // Screens and the opaque parts of apertures terminate the ray.
        _ => {}
    }
}

fn emit_source(source: &Element, density: usize) -> impl Iterator<Item = Ray> + '_ {
    let point = source.kind == Kind::PointSource;
    let count = if point {
        density.max(8)
    } else {
        density.max(1)
    };
    let spread = source.spread.abs().clamp(1.0, 360.0);
    let center = source.angle.to_radians();
    let parallel_direction = Point::angle(center);
    let spectrum = if source.composite {
        Spectrum::Composite
    } else {
        Spectrum::Mono(source.wavelength)
    };
    (0..count).map(move |index| {
        let ratio = if count == 1 {
            0.5
        } else {
            index as f64 / (count - 1) as f64
        };
        let (origin, direction) = if point {
            let offset = if spread >= 360.0 - 1e-9 {
                std::f64::consts::TAU * index as f64 / count as f64
            } else {
                spread.to_radians() * (ratio - 0.5)
            };
            (source.a, Point::angle(center + offset))
        } else {
            (source.a + (source.b - source.a) * ratio, parallel_direction)
        };
        Ray {
            origin,
            direction,
            spectrum,
            intensity: 1.0,
            depth: 0,
        }
    })
}

/// Packed [x1, y1, x2, y2, wavelength (nm), relative intensity] segments
/// and a flag indicating when the global work or segment budget was reached.
pub fn trace(elements: &[Element], density: usize) -> (Vec<f64>, bool) {
    let mut sources = elements
        .iter()
        .filter(|e| !e.hidden && matches!(e.kind, Kind::PointSource | Kind::Beam))
        .peekable();
    if sources.peek().is_none() {
        return (Vec::new(), false);
    }
    let surfaces = Surface::collect(elements);
    let mut index = None;
    let mut budget = MAX_INTERSECTION_TESTS;
    let mut output = Vec::with_capacity(density.min(MAX_SEGMENTS) * STRIDE);
    let mut pending = VecDeque::new();
    for source in sources {
        for initial in emit_source(source, density) {
            let mut next = Some(initial);
            while let Some(ray) = next {
                // Delay construction for sparse sources until enough secondary rays appear.
                if surfaces.len() >= INDEX_SURFACES
                    && index.is_none()
                    && (density >= INDEX_RAYS || output.len() >= INDEX_RAYS * STRIDE)
                {
                    index = Some(bvh::Bvh::new(&surfaces));
                }
                let hit = if let Some(tree) = &mut index {
                    // An unfinished search must never emit a provisional, possibly wrong hit.
                    let Ok(hit) = tree.nearest(&surfaces, &ray, &mut budget) else {
                        return (output, true);
                    };
                    hit
                } else {
                    if budget < surfaces.len() {
                        return (output, true);
                    }
                    budget -= surfaces.len();
                    nearest_linear(&surfaces, &ray)
                };
                let distance = hit.as_ref().map_or(OPEN_RAY_LENGTH, |h| h.distance);
                let end = ray.origin + ray.direction * distance;
                output.extend_from_slice(&[
                    ray.origin.x,
                    ray.origin.y,
                    end.x,
                    end.y,
                    ray.spectrum.display_wavelength(),
                    ray.intensity,
                ]);
                let segments = output.len() / STRIDE;
                if segments >= MAX_SEGMENTS || budget == 0 {
                    return (output, true);
                }
                // A mirror or ordinary lens continues one path without ever
                // allocating a queue. Existing branches still go first (FIFO).
                next = pending.pop_front();
                if let Some(hit) = hit.filter(|_| ray.depth < MAX_INTERACTIONS) {
                    let max_pending = (MAX_SEGMENTS - segments).min(budget);
                    interact(ray, hit, end, |direction, spectrum, factor| {
                        if next.is_some() && pending.len() + 1 >= max_pending {
                            return;
                        }
                        let outgoing = Ray {
                            origin: end + direction * (32.0 * EPSILON),
                            direction,
                            spectrum,
                            intensity: ray.intensity * factor,
                            depth: ray.depth + 1,
                        };
                        if next.is_none() {
                            next = Some(outgoing);
                        } else {
                            pending.push_back(outgoing);
                        }
                    });
                }
            }
        }
    }
    (output, false)
}
