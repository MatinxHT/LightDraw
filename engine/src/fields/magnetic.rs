// SPDX-License-Identifier: GPL-3.0-only

use super::{append_path, contours, rk4};
use crate::{Element, Kind, Point};
use std::f64::consts::TAU;
use std::sync::LazyLock;

// μ₀/(4π) with all lengths in millimetres, yielding B in teslas.
const MU: f64 = 1e-4;
const CORE_SQUARED: f64 = 25.0;
const SEGMENTS: usize = 96;
const DA: f64 = TAU / SEGMENTS as f64;

pub fn magnetic(elements: &[Element], density: usize) -> Vec<f64> {
    let mut wires = Vec::new();
    let mut loops = Vec::new();
    let mut vertical_wires = Vec::new();
    let mut vertical_loops = Vec::new();
    for e in elements
        .iter()
        .filter(|e| !e.hidden && e.current.abs() > 1e-12)
    {
        match e.kind {
            Kind::Wire if e.a.distance(e.b) > 1e-6 => wires.push(e),
            Kind::VerticalWire => vertical_wires.push(e),
            Kind::Loop if e.radius > 1e-6 => loops.push(e),
            Kind::VerticalLoop if e.radius > 1e-6 => vertical_loops.push(e),
            _ => (),
        }
    }
    if wires.len() + vertical_wires.len() > 256 || loops.len() + vertical_loops.len() > 32 {
        return vec![f64::NAN];
    }
    let density = density.clamp(4, 48);
    let mut output = Vec::new();
    if !wires.is_empty() || !loops.is_empty() {
        normal_samples(&wires, &loops, density, &mut output);
    }
    if !vertical_wires.is_empty() || !vertical_loops.is_empty() {
        in_plane_lines(&vertical_wires, &vertical_loops, density, &mut output);
    }
    output
}

/// Normal field of finite wires and circular loops lying in the drawing plane.
fn normal_at(p: Point, wires: &[&Element], loops: &[&Element], radials: &[Point]) -> f64 {
    let mut bz = 0.0;
    for wire in wires {
        // Closed form Biot–Savart integral for a finite straight segment.
        let axis = (wire.b - wire.a).normalized();
        let d = axis.cross(p - wire.a);
        let r2 = (d * d).max(CORE_SQUARED);
        let sin = |l: f64| l / (l * l + r2).sqrt();
        let sines = sin(axis.dot(p - wire.a)) + sin(axis.dot(wire.b - p));
        bz += wire.current * d / r2 * sines;
    }
    for ring in loops {
        let rel = p - ring.a;
        let mut integral = 0.0;
        for radial in radials {
            let delta = rel - *radial * ring.radius;
            let r2 = delta.length_squared().max(CORE_SQUARED);
            integral += radial.perp().cross(delta) / (r2 * r2.sqrt());
        }
        bz += integral * (ring.radius * DA * ring.current);
    }
    MU * bz
}

fn normal_samples(wires: &[&Element], loops: &[&Element], density: usize, output: &mut Vec<f64>) {
    let mut min = Point::new(f64::INFINITY, f64::INFINITY);
    let mut max = -min;
    let mut include = |p: Point| {
        min.x = min.x.min(p.x);
        min.y = min.y.min(p.y);
        max.x = max.x.max(p.x);
        max.y = max.y.max(p.y);
    };
    for wire in wires {
        include(wire.a);
        include(wire.b);
    }
    for ring in loops {
        let r = Point::new(ring.radius, ring.radius);
        include(ring.a - r);
        include(ring.a + r);
    }
    let pad = Point::new(320.0, 320.0);
    min = min - pad;
    max = max + pad;
    // Very large imports must not allocate a grid proportional to their size.
    let cost = wires.len() + loops.len() * SEGMENTS;
    let side = (4_000_000.0 / cost as f64).sqrt().min(144.0);
    let step = (300.0 / density as f64)
        .max(10.0)
        .max((max.x - min.x).max(max.y - min.y) / side);
    min.x = (min.x / step).floor() * step;
    min.y = (min.y / step).floor() * step;
    let nx = ((max.x - min.x) / step) as usize;
    let ny = ((max.y - min.y) / step) as usize;

    let radials: Vec<_> = (0..SEGMENTS)
        .map(|i| Point::angle((i as f64 + 0.5) * DA))
        .collect();
    let mut samples = Vec::new();
    let mut magnitudes = Vec::new();
    for j in 0..=ny {
        for i in 0..=nx {
            let p = min + Point::new(i as f64, j as f64) * step;
            let bz = normal_at(p, wires, loops, &radials);
            if bz.abs() > 1e-18 && bz.is_finite() {
                samples.push((i, j, p, bz));
                magnitudes.push(bz.abs());
            }
        }
    }
    if magnitudes.is_empty() {
        return;
    }
    // Thin the weak-field background relative to the 97th percentile of |B|.
    let index = (magnitudes.len() - 1) * 97 / 100;
    let reference = *magnitudes.select_nth_unstable_by(index, f64::total_cmp).1;
    for (i, j, point, bz) in samples {
        let ratio = bz.abs() / reference;
        let stride = if ratio >= 0.4 {
            1
        } else if ratio >= 0.15 {
            2
        } else if ratio >= 0.05 {
            4
        } else {
            6
        };
        if i % stride == 0 && j % stride == 0 {
            output.extend_from_slice(&[0.0, point.x, point.y, bz]);
        }
    }
}

struct VerticalLoop {
    center: Point,
    axis_radius: Point,
    radius: f64,
    current: f64,
}

// Pair ±θ on the 96-point ring. Their projected contributions are equal.
// At r = point − center let a be the radius vector to the positive crossing.
// The projected Biot–Savart integral, before multiplying by I R dθ, is
// Σ (r cos θ − a)⊥ / (s − b cos θ)^(3/2), s = r² + R², b = 2 r·a.
// Once s^(-3/2) is factored out, the two scalar sums depend only on b/s.
// Tabulate those sums once per worker, keeping the exact softened quadrature
// inside the wire core where that factorization would no longer be valid.
const INTERVALS: usize = 4096;
const HALF: usize = SEGMENTS / 2;
static COSINES: LazyLock<[f64; HALF]> =
    LazyLock::new(|| std::array::from_fn(|i| ((i as f64 + 0.5) * DA).cos()));

struct Coefficients {
    value: Point,
    slope: Point,
}

static RING_TABLE: LazyLock<Vec<Coefficients>> = LazyLock::new(|| {
    // Sample uniformly in u = sqrt(1 − |b|/s) to resolve the steep peak near
    // the wire. The derivative is with respect to the fractional array index.
    (0..=INTERVALS)
        .map(|i| {
            let u = i as f64 / INTERVALS as f64;
            let mut value = Point::default();
            let mut slope = Point::default();
            for &c in COSINES.iter() {
                let d = 1.0 - (1.0 - u * u) * c;
                let weight = Point::new(1.0, c) / (d * d.sqrt());
                value = value + weight;
                slope = slope + weight * (-3.0 * u * c / (d * INTERVALS as f64));
            }
            Coefficients { value, slope }
        })
        .collect()
});

impl VerticalLoop {
    fn quadrature(&self, r: Point, s: f64, b: f64) -> Point {
        let mut sum = Point::default();
        for &c in COSINES.iter() {
            let d2 = (s - b * c).max(CORE_SQUARED);
            sum = sum + (r * c - self.axis_radius) / (d2 * d2.sqrt());
        }
        sum
    }

    fn integral(&self, r: Point, table: &[Coefficients]) -> Point {
        let s = r.length_squared() + self.radius * self.radius;
        let b = 2.0 * r.dot(self.axis_radius);
        if s - b.abs() <= CORE_SQUARED {
            return self.quadrature(r, s, b);
        }
        let index = ((s - b.abs()) / s).sqrt() * INTERVALS as f64;
        let i = (index as usize).min(INTERVALS - 1);
        let t = index - i as f64;
        let first = &table[i];
        let last = &table[i + 1];
        // Cubic Hermite interpolation. The cosine-weighted sum is odd in b.
        let weights = first.value
            + (last.value - first.value) * (t * t * (3.0 - 2.0 * t))
            + (first.slope * (1.0 - t) - last.slope * t) * (t * (1.0 - t));
        (r * weights.y.copysign(b) - self.axis_radius * weights.x) / (s * s.sqrt())
    }
}

struct InPlane<'a> {
    wires: &'a [&'a Element],
    loops: Vec<VerticalLoop>,
    table: &'static [Coefficients],
    // Where current crosses the drawing plane.
    crossings: Vec<Point>,
}

impl<'a> InPlane<'a> {
    fn new(wires: &'a [&'a Element], loops: &[&Element]) -> Self {
        let mut crossings: Vec<_> = wires.iter().map(|w| w.a).collect();
        let loops = loops
            .iter()
            .map(|e| {
                let axis = Point::angle(e.angle.to_radians());
                crossings.push(e.a + axis * e.radius);
                crossings.push(e.a - axis * e.radius);
                VerticalLoop {
                    center: e.a,
                    axis_radius: axis * e.radius,
                    radius: e.radius,
                    current: e.current,
                }
            })
            .collect();
        Self {
            wires,
            loops,
            crossings,
            table: &RING_TABLE,
        }
    }

    fn field(&self, p: Point) -> Point {
        let mut b = Point::default();
        for wire in self.wires {
            let r = p - wire.a;
            b = b + r.perp() * (2.0 * wire.current / r.length_squared().max(CORE_SQUARED));
        }
        for ring in &self.loops {
            let sum = ring.integral(p - ring.center, self.table);
            b = b + sum.perp() * (2.0 * ring.current * ring.radius * DA);
        }
        b * MU
    }

    fn nearest(&self, p: Point) -> f64 {
        self.crossings
            .iter()
            .map(|&c| (p - c).length_squared())
            .fold(f64::INFINITY, f64::min)
            .sqrt()
    }

    fn path(&self, seed: Point, center: Point, extent: f64, max_steps: usize) -> Vec<Point> {
        let initial = self.field(seed).normalized();
        let trace = |sign: f64| {
            let mut path = vec![seed];
            let mut p = seed;
            for i in 0..max_steps {
                let distance = self.nearest(p);
                if distance <= 4.0 || p.distance(center) > extent {
                    break;
                }
                let step = (0.08 * distance).clamp(1.2, 6.0);
                let Some(segment) = rk4(p, sign * step, |x| self.field(x)) else {
                    break;
                };
                let next = segment.end;
                if i >= 24
                    && next.distance(seed) <= step
                    && self.field(next).normalized().dot(initial) > 0.5
                {
                    path.push(seed);
                    return (path, true);
                }
                path.push(next);
                p = next;
            }
            (path, false)
        };
        let (forward, closed) = trace(1.0);
        if closed {
            return forward;
        }
        let (mut backward, closed) = trace(-1.0);
        backward.reverse();
        if !closed {
            backward.extend(forward.into_iter().skip(1));
        }
        backward
    }
}

fn in_plane_lines(wires: &[&Element], loops: &[&Element], density: usize, output: &mut Vec<f64>) {
    let sources = wires.iter().chain(loops);
    let center = sources.clone().fold(Point::default(), |sum, e| sum + e.a)
        / (wires.len() + loops.len()) as f64;
    let radius = sources
        .map(|e| {
            let size = if e.kind == Kind::VerticalLoop {
                e.radius
            } else {
                0.0
            };
            e.a.distance(center) + size
        })
        .fold(0.0, f64::max);
    let base = (density / 2).max(3);
    let outer = 2.0 * (28.0 + (base - 1) as f64 * 24.0);
    if loops.is_empty() {
        contours::trace(wires, center, radius + 2.0 * outer, density, output);
        return;
    }

    let field = InPlane::new(wires, loops);
    let mut seeds = Vec::new();
    for wire in wires {
        let count = ((base as f64 * wire.current.abs()).round() as usize).clamp(1, 96);
        let outward = wire.a - center;
        let angle = outward.y.atan2(outward.x);
        for i in 0..count {
            let t = i as f64 / (count - 1).max(1) as f64;
            let r = 28.0 * (outer / 28.0).powf(t);
            let candidate = (0..14)
                .map(|j| wire.a + Point::angle(angle + TAU * j as f64 / 14.0) * r)
                .find(|&p| field.nearest(p) > 10.0);
            if let Some(p) = candidate {
                seeds.push(p);
            }
        }
    }
    for ring in &field.loops {
        let count = ((base as f64 * ring.current.abs()).round() as usize).clamp(4, 96);
        for i in 0..count {
            let t = 2.0 * i as f64 / (count - 1) as f64 - 1.0;
            seeds.push(
                ring.center
                    + ring.axis_radius * (0.82 * t)
                    + ring.axis_radius.perp() * (7.5 / ring.radius),
            );
        }
    }
    let cost = wires.len() + loops.len() * SEGMENTS / 2;
    let count = seeds.len().min((24_000 / cost).min(256));
    let max_steps = (6_000_000 / (cost * count)).min(4_000);
    for i in 0..count {
        let seed = seeds[i * seeds.len() / count];
        let path = field.path(seed, center, radius + outer * 4.0, max_steps);
        append_path(output, &path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fields::unpack_paths;

    fn source(kind: Kind, x: f64, current: f64) -> Element {
        Element {
            kind,
            a: Point::new(x, 0.0),
            current,
            ..Element::default()
        }
    }

    #[test]
    fn right_hand_rule_for_vertical_wires_and_sign_reversal() {
        let p = Point::new(1000.0, 0.0);
        let wire = source(Kind::VerticalWire, 0.0, 1.0);
        let reversed = Element {
            current: -1.0,
            ..wire
        };
        let field = InPlane::new(&[&wire], &[]).field(p);
        assert!(field.distance(Point::new(0.0, 2e-7)) < 1e-14);
        assert_eq!(
            InPlane::new(&[&wire, &reversed], &[]).field(p),
            Point::default()
        );
        assert!(magnetic(&[wire, reversed], 8).is_empty());
        for e in [wire, reversed] {
            let lines = unpack_paths(&magnetic(&[e], 16));
            assert_eq!(lines.len(), 8);
            for line in lines {
                assert_eq!(line.first(), line.last());
                assert!(line[0].cross(line[1]) * e.current > 0.0);
                assert!(
                    line.iter()
                        .all(|p| (line[0].length() - p.length()).abs() < 1e-9)
                );
            }
        }
    }

    #[test]
    fn marching_squares_stitches_and_orients_superposed_contours() {
        let left = source(Kind::VerticalWire, -80.0, 1.0);
        for sign in [1.0, -1.0] {
            let right = source(Kind::VerticalWire, 80.0, sign);
            let wires = [&left, &right];
            let field = InPlane::new(&wires, &[]);
            let paths = unpack_paths(&magnetic(&[left, right], 12));
            assert!(paths.iter().any(|path| path.first() == path.last()));
            for path in paths {
                for pair in path.windows(2) {
                    let midpoint = (pair[1] + pair[0]) / 2.0;
                    assert!((pair[1] - pair[0]).dot(field.field(midpoint)) > 0.0);
                }
                if path.first() != path.last() {
                    // Open paths can end only where the grid clips them.
                    for p in [path.first().unwrap(), path.last().unwrap()] {
                        assert!(p.x.abs().max(p.y.abs()) > 660.0);
                    }
                }
            }
        }
    }

    #[test]
    fn finite_conductor_obeys_analytic_biot_savart_and_reverses_markers() {
        let wire = Element {
            b: Point::new(100.0, 0.0),
            ..source(Kind::Wire, -100.0, 1.0)
        };
        let b = normal_at(Point::new(0.0, 100.0), &[&wire], &[], &[]);
        assert!((b - 2.0_f64.sqrt() * 1e-6).abs() < 1e-14);
        let reversed = Element {
            current: -1.0,
            ..wire
        };
        assert!(magnetic(&[wire, reversed], 8).is_empty());
        let samples = magnetic(&[wire], 16);
        assert!(!samples.is_empty());
        for &[tag, _, y, bz] in samples.as_chunks::<4>().0 {
            assert_eq!(tag, 0.0);
            assert!(bz * y > 0.0);
        }
    }

    #[test]
    fn loop_center_field_has_the_same_magnitude_in_either_plane() {
        let ring = source(Kind::Loop, 0.0, 2.0);
        let rotated = Element {
            kind: Kind::VerticalLoop,
            angle: 90.0,
            ..ring
        };
        let radials = (0..SEGMENTS)
            .map(|i| Point::angle((i as f64 + 0.5) * DA))
            .collect::<Vec<_>>();
        let expected = MU * TAU * ring.current / ring.radius;
        let bz = normal_at(Point::default(), &[], &[&ring], &radials);
        assert!((bz - expected).abs() < 1e-14);
        let b = InPlane::new(&[], &[&rotated]).field(Point::default());
        assert!(b.distance(Point::new(expected, 0.0)) < 1e-14);
    }

    #[test]
    fn tabulated_loop_integral_agrees_with_direct_quadrature() {
        for radius in [8.0, 80.0, 150.0, 600.0, 12000.0] {
            let ring = VerticalLoop {
                center: Point::default(),
                axis_radius: Point::angle(0.7) * radius,
                radius,
                current: 1.0,
            };
            // Include both signs, the softened core, the steep gradient just
            // outside it, and points far away from the current loop.
            for offset in [-2.0, 0.0, 4.0, 5.1, 15.0, radius, radius * 10.0] {
                for i in 0..128 {
                    let r = Point::angle(0.7 + i as f64 * TAU / 128.0) * (radius + offset);
                    let s = r.length_squared() + radius * radius;
                    let b = 2.0 * r.dot(ring.axis_radius);
                    let expected = ring.quadrature(r, s, b);
                    let actual = ring.integral(r, &RING_TABLE);
                    assert!(actual.distance(expected) <= 1e-8 * expected.length());
                }
            }
        }
    }

    #[test]
    fn mixed_loop_and_wire_paths_follow_the_combined_field() {
        let wire = source(Kind::VerticalWire, -130.0, -1.0);
        let ring = source(Kind::VerticalLoop, 100.0, 1.0);
        let paths = unpack_paths(&magnetic(&[wire, ring], 12));
        let wires = [&wire];
        let field = InPlane::new(&wires, &[&ring]);
        assert!(paths.len() >= 8);
        for path in paths {
            for pair in path.windows(2) {
                let midpoint = (pair[1] + pair[0]) / 2.0;
                assert!((pair[1] - pair[0]).dot(field.field(midpoint)) > 0.0);
            }
        }
    }

    #[test]
    fn limits_and_large_geometry_keep_sampling_bounded() {
        let ring = source(Kind::Loop, 0.0, 1.0);
        let wire = source(Kind::VerticalWire, 0.0, 1.0);
        assert!(magnetic(&[wire; 257], 48)[0].is_nan());
        assert!(magnetic(&[ring; 33], 48)[0].is_nan());
        let huge = Element {
            radius: 1e9,
            ..ring
        };
        let data = magnetic(&[huge], 48);
        assert!(data.len() < 100_000);
        assert!(data.iter().all(|x| x.is_finite()));
    }
}
