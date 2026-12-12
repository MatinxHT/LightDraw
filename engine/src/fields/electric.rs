// SPDX-License-Identifier: GPL-3.0-only

use super::{append_path, rk4};
use crate::{Element, Kind, Point};
use std::f64::consts::TAU;

// k_e × (10⁻⁹ C/nC) / (10⁻³ m/mm) gives V·mm/nC.
const K: f64 = 8_987.551_792_3;
const MAX_PANELS: usize = 256;
const MAX_STEPS: usize = 700;

#[derive(Clone, Copy)]
struct Charge {
    position: Point,
    q: f64,
}

fn potential(p: Point, charges: &[Charge]) -> f64 {
    charges
        .iter()
        .map(|c| K * c.q / p.distance(c.position).max(1e-6))
        .sum()
}

/// E in V/mm, using the same origin for electric potential as the plate solver.
fn field(p: Point, charges: &[Charge]) -> Point {
    let mut sum = Point::default();
    for c in charges {
        let delta = p - c.position;
        let r2 = delta.length_squared().max(1e-12);
        sum = sum + delta * (c.q / (r2 * r2.sqrt()));
    }
    sum * K
}

#[derive(Clone, Copy)]
struct Panel {
    center: Point,
    delta: Point,
    volts: f64,
}

fn panels(plates: &[&Element]) -> Vec<Panel> {
    let mut result = Vec::new();
    let limit = (MAX_PANELS / plates.len().max(1)).min(32);
    for plate in plates {
        let length = plate.a.distance(plate.b);
        let count = ((length / 25.0).ceil() as usize).max(4).min(limit);
        let delta = (plate.b - plate.a) / count as f64;
        for i in 0..count {
            result.push(Panel {
                center: plate.a + delta * (i as f64 + 0.5),
                delta,
                volts: plate.potential,
            });
        }
    }
    result
}

// Use the specified potential at each panel midpoint. The self-interaction
// radius regularizes the singularity of the point-panel approximation.
fn influence(receiver: &Panel, source: &Panel, same_panel: bool) -> f64 {
    let r = if same_panel {
        0.35 * source.delta.length()
    } else {
        receiver.center.distance(source.center)
    };
    K / r.max(0.5)
}

fn induced_charges(panels: &[Panel], sources: &[Charge]) -> Vec<f64> {
    let n = panels.len();
    let mut rows = vec![vec![0.0; n + 1]; n];
    for (i, receiver) in panels.iter().enumerate() {
        for (j, source) in panels.iter().enumerate() {
            rows[i][j] = influence(receiver, source, i == j);
        }
        rows[i][n] = receiver.volts - potential(receiver.center, sources);
    }

    // Gaussian elimination with partial pivoting. Skip a redundant constraint
    // (e.g. coincident tiny plates) instead of propagating a division by zero.
    for i in 0..n {
        let mut pivot = i;
        for j in i + 1..n {
            if rows[j][i].abs() > rows[pivot][i].abs() {
                pivot = j;
            }
        }
        rows.swap(i, pivot);
        let (head, tail) = rows.split_at_mut(i + 1);
        let row = &head[i];
        if row[i].abs() < 1e-12 {
            continue;
        }
        for other in tail {
            let factor = other[i] / row[i];
            for (dest, &source) in other[i + 1..].iter_mut().zip(&row[i + 1..]) {
                *dest -= factor * source;
            }
        }
    }
    let mut q = vec![0.0; n];
    for i in (0..n).rev() {
        let row = &rows[i];
        let mut rhs = row[n];
        for j in i + 1..n {
            rhs -= row[j] * q[j];
        }
        if row[i].abs() >= 1e-12 {
            q[i] = rhs / row[i];
        }
    }
    q
}

fn nearest_on_plate(p: Point, plate: &Element) -> Point {
    let delta = plate.b - plate.a;
    let t = (p - plate.a).dot(delta) / delta.length_squared().max(1e-12);
    plate.a + delta * t.clamp(0.0, 1.0)
}

struct Field<'a> {
    charges: &'a [Charge],
    point_count: usize,
    plates: &'a [&'a Element],
    positive_present: bool,
    center: Point,
    radius: f64,
}

impl Field<'_> {
    fn trace(&self, start: Point, seed: Point, direction: f64, output: &mut Vec<f64>) {
        let mut points = Vec::with_capacity(64);
        points.extend_from_slice(&[start, seed]);
        let mut current = seed;
        let stride = 7.0 * direction;
        'path: while points.len() < MAX_STEPS + 2 {
            // Outside the sphere enclosing all sources, the clearance is a
            // lower bound on distance to any charge or plate. Group up to 16
            // samples per RK4 evaluation only in this smooth far field. A
            // sharp turn near a field null falls back to the ordinary step.
            let clearance = current.distance(self.center) - self.radius;
            let mut count = ((clearance / 96.0) as usize)
                .min(16)
                .min(MAX_STEPS + 2 - points.len());
            while count > 1 {
                let h = stride * count as f64;
                if let Some(step) = rk4(current, h, |p| field(p, self.charges))
                    && step.first.dot(step.last) >= 0.99
                {
                    // Cubic dense output retains the original 7 mm spacing
                    // for rendering and clipping at the simulation boundary.
                    for j in 1..=count {
                        let t = j as f64 / count as f64;
                        let tangent = step.first * (1.0 - t) - step.last * t;
                        let p = current
                            + (step.end - current) * (t * t * (3.0 - 2.0 * t))
                            + tangent * (t * (1.0 - t) * h);
                        if (p - start).length_squared() > 2200.0 * 2200.0 {
                            break 'path;
                        }
                        points.push(p);
                    }
                    current = step.end;
                    continue 'path;
                }
                count /= 2;
            }
            let Some(step) = rk4(current, stride, |p| field(p, self.charges)) else {
                return;
            };
            let next = step.end;
            if (next - start).length_squared() > 2200.0 * 2200.0 {
                break;
            }
            let hit_plate = self
                .plates
                .iter()
                .map(|plate| nearest_on_plate(next, plate))
                .find(|&p| (p - next).length_squared() <= 25.0);
            let captured = hit_plate.or_else(|| {
                self.charges[..self.point_count]
                    .iter()
                    .find(|c| {
                        c.q * direction < 0.0 && (c.position - next).length_squared() <= 169.0
                    })
                    .map(|c| c.position)
            });
            if let Some(end) = captured {
                // Forward integration already supplied paths from a positive
                // source. Backward integration fills in those from infinity.
                if direction < 0.0 && self.positive_present {
                    return;
                }
                points.push(end);
                break;
            }
            points.push(next);
            current = next;
        }
        if direction < 0.0 {
            points.reverse();
        }
        append_path(output, &points);
    }
}

pub fn electric(elements: &[Element], density: usize) -> Vec<f64> {
    let mut charges = Vec::new();
    let mut plates = Vec::new();
    for e in elements.iter().filter(|e| !e.hidden) {
        match e.kind {
            Kind::Charge if e.charge.abs() > 1e-10 => charges.push(Charge {
                position: e.a,
                q: e.charge,
            }),
            Kind::Plate if e.a.distance(e.b) > 1e-6 => plates.push(e),
            _ => (),
        }
    }
    if plates.len() > MAX_PANELS || charges.len() > 512 {
        return vec![f64::NAN];
    }
    // Co-located charges are one physical source. Merge before assigning
    // seeds and capture radii so a neutral pair cannot absorb nearby lines.
    let mut merged: Vec<Charge> = Vec::with_capacity(charges.len());
    for charge in charges {
        if let Some(c) = merged.iter_mut().find(|c| c.position == charge.position) {
            c.q += charge.q;
        } else {
            merged.push(charge);
        }
    }
    merged.retain(|c| c.q.abs() > 1e-10);
    let mut charges = merged;
    let point_count = charges.len();
    let panels = panels(&plates);
    let induced = induced_charges(&panels, &charges);
    for (panel, q) in panels.iter().zip(induced) {
        charges.push(Charge {
            position: panel.center,
            q,
        });
    }
    let total: f64 = charges.iter().map(|c| c.q.abs()).sum();
    if total <= 1e-10 || !total.is_finite() {
        return vec![];
    }

    let center = charges
        .iter()
        .fold(Point::default(), |sum, c| sum + c.position)
        / charges.len() as f64;
    let radius = charges
        .iter()
        .map(|c| c.position)
        .chain(plates.iter().flat_map(|e| [e.a, e.b]))
        .map(|p| center.distance(p))
        .fold(0.0, f64::max);
    let simulation = Field {
        charges: &charges,
        point_count,
        plates: &plates,
        positive_present: charges.iter().any(|c| c.q > 1e-10),
        center,
        radius,
    };
    let average = total / charges.len() as f64;
    let density = density.clamp(8, 96) as f64;
    let mut seeds = Vec::new();
    for (i, charge) in charges.iter().enumerate() {
        if charge.q.abs() <= 1e-10 {
            continue;
        }
        let weight = (charge.q.abs() / average).sqrt().min(4.0);
        let sign = charge.q.signum();
        if i < point_count {
            let count = (weight * density).round().max(1.0) as usize;
            for j in 0..count {
                let radial = Point::angle(TAU * j as f64 / count as f64);
                seeds.push((charge.position, charge.position + radial * 18.0, sign));
            }
        } else {
            // Seed both faces normal to the plate, rather than treating each
            // panel as an isolated, omnidirectional point source.
            let panel = panels[i - point_count];
            let normal = panel.delta.perp().normalized();
            let count = (weight * density / 16.0).round().max(1.0) as usize;
            for j in 0..count {
                let p = panel.center + panel.delta * ((j as f64 + 0.5) / count as f64 - 0.5);
                for side in [-1.0, 1.0] {
                    seeds.push((p, p + normal * (side * 8.0), sign));
                }
            }
        }
    }

    // Degrade density rather than truncate paths. Distribute the remaining
    // samples over the whole scene, preserving superposition of every source.
    let mut output = Vec::new();
    let max_lines = (12_000 / charges.len()).clamp(1, 768);
    let count = seeds.len().min(max_lines);
    for i in 0..count {
        let (start, seed, direction) = seeds[i * seeds.len() / count];
        simulation.trace(start, seed, direction, &mut output);
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fields::unpack_paths;

    fn charge(x: f64, q: f64) -> Element {
        Element {
            kind: Kind::Charge,
            a: Point::new(x, 0.0),
            charge: q,
            ..Element::default()
        }
    }

    fn plate(x: f64, v: f64) -> Element {
        Element {
            kind: Kind::Plate,
            a: Point::new(x, -150.0),
            b: Point::new(x, 150.0),
            potential: v,
            ..Element::default()
        }
    }

    #[test]
    fn coulomb_units_and_superposition() {
        let q = Charge {
            position: Point::default(),
            q: 1.0,
        };
        let p = Point::new(1000.0, 0.0);
        assert!((potential(p, &[q]) - 8.9875517923).abs() < 1e-10);
        assert!((field(p, &[q]).x - 0.0089875517923).abs() < 1e-12);
        assert_eq!(
            field(
                p,
                &[
                    q,
                    Charge {
                        position: p * 2.0,
                        ..q
                    }
                ]
            ),
            Point::default()
        );
        assert!(electric(&[charge(0.0, 1.0), charge(0.0, -1.0)], 8).is_empty());
        let q = charge(-100.0, 1.0);
        assert_eq!(
            electric(&[q, charge(0.0, 1.0), charge(0.0, -1.0)], 8),
            electric(&[q], 8)
        );
    }

    #[test]
    fn lines_run_out_of_positive_charges_and_into_negative_ones() {
        for q in [1.0, -1.0] {
            let source = charge(50.0, q);
            let paths = unpack_paths(&electric(&[source], 24));
            assert_eq!(paths.len(), 24);
            for path in paths {
                let first = path[0].distance(source.a);
                let last = path.last().unwrap().distance(source.a);
                assert!((last - first) * q > 2100.0);
            }
        }

        let left = charge(-100.0, 1.0);
        let right = charge(100.0, -1.0);
        let dipole = unpack_paths(&electric(&[left, right], 24));
        assert!(
            dipole
                .iter()
                .any(|path| path[0] == left.a && path.last() == Some(&right.a))
        );
        assert!(
            dipole
                .iter()
                .all(|path| path[0] != right.a && path.last() != Some(&left.a))
        );
    }

    #[test]
    fn panel_solution_satisfies_boundary_potentials_with_external_charge() {
        let sources = [Charge {
            position: Point::new(0.0, 20.0),
            q: 1.0,
        }];
        let panels = panels(&[&plate(-100.0, 0.0), &plate(100.0, 75.0)]);
        let q = induced_charges(&panels, &sources);
        for (i, panel) in panels.iter().enumerate() {
            let mut voltage = potential(panel.center, &sources);
            for (j, source) in panels.iter().enumerate() {
                voltage += q[j] * influence(panel, source, i == j);
            }
            assert!((voltage - panel.volts).abs() < 1e-8);
        }
    }

    #[test]
    fn capacitor_lines_leave_high_plate_and_stop_at_low_plate() {
        let left = plate(-50.0, 80.0);
        let right = plate(50.0, -80.0);
        let lines = unpack_paths(&electric(&[left, right], 24));
        let interior: Vec<_> = lines
            .iter()
            .filter(|line| line[0].x == left.a.x && line[0].y.abs() < 75.0 && line[1].x > left.a.x)
            .collect();
        assert!(interior.len() >= 4);
        for line in interior {
            assert_eq!(line.last().unwrap().x, right.a.x);
            assert!(line.windows(2).all(|pair| pair[0].x < pair[1].x));
        }
        assert!(electric(&[plate(0.0, 0.0)], 24).is_empty());
    }

    #[test]
    fn far_field_batches_match_fixed_step_rk4() {
        let left = plate(-115.0, 100.0);
        let right = plate(115.0, -100.0);
        let plates = [&left, &right];
        let panels = panels(&plates);
        let charges: Vec<_> = induced_charges(&panels, &[])
            .into_iter()
            .zip(&panels)
            .map(|(q, panel)| Charge {
                q,
                position: panel.center,
            })
            .collect();
        let adaptive = Field {
            charges: &charges,
            point_count: 0,
            plates: &plates,
            positive_present: true,
            center: Point::default(),
            radius: left.a.length(),
        };
        // An infinite near-field radius forces a separate 7 mm step at every
        // sample, including those far outside the capacitor.
        let fixed = Field {
            radius: f64::INFINITY,
            ..adaptive
        };
        for y in [-140.0, -90.0, 0.0, 60.0, 110.0, 135.0] {
            let start = Point::new(left.a.x, y);
            let seed = start - Point::new(8.0, 0.0);
            let (mut actual, mut expected) = (Vec::new(), Vec::new());
            adaptive.trace(start, seed, 1.0, &mut actual);
            fixed.trace(start, seed, 1.0, &mut expected);
            assert!(expected.len() > 250);
            assert_eq!(actual.len(), expected.len());
            for (a, b) in actual.iter().zip(expected) {
                assert!((a - b).abs() < 0.02, "{a} vs {b}");
            }
        }
    }

    #[test]
    fn oversized_scene_returns_the_error_sentinel_before_solving() {
        assert!(electric(&[plate(0.0, 1.0); 257], 24)[0].is_nan());
        assert!(electric(&[charge(0.0, 1.0); 513], 24)[0].is_nan());
    }
}
