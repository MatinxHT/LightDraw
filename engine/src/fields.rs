// SPDX-License-Identifier: GPL-3.0-only

//! Lengths are measured in mm. Both kinds of field line are packed in the
//! physical direction, including lines integrated backwards from a sink.
//! A path starts with its point count followed by interleaved x, y coordinates.
//! A count of zero introduces a magnetic sample (x, y, signed Bz in teslas).
//! `electromagnetic` packs `[electric_len, ...electric_data, ...magnetic_data]`
//! when non-empty.

use crate::{Element, Point};

mod contours;
mod electric;
mod magnetic;

pub use electric::electric;
pub use magnetic::magnetic;

pub fn electromagnetic(elements: &[Element], density: usize) -> Vec<f64> {
    let e = electric(elements, density.clamp(8, 96));
    if e.first().is_some_and(|x| x.is_nan()) {
        return e;
    }
    let m = magnetic(elements, (density / 2).clamp(4, 48));
    if m.first().is_some_and(|x| x.is_nan()) {
        return m;
    }
    if e.is_empty() && m.is_empty() {
        return Vec::new();
    }
    let mut output = Vec::with_capacity(1 + e.len() + m.len());
    output.push(e.len() as f64);
    output.extend_from_slice(&e);
    output.extend_from_slice(&m);
    output
}

fn append_path(output: &mut Vec<f64>, points: &[Point]) {
    if points.len() < 2 {
        return;
    }
    output.push(points.len() as f64);
    for point in points {
        output.extend_from_slice(&[point.x, point.y]);
    }
}

struct Step {
    end: Point,
    first: Point,
    last: Point,
}

// Integrate a unit tangent field in arc length. A cancellation point has no
// defined tangent, so stop there instead of duplicating it for every step.
#[inline]
fn rk4(p: Point, step: f64, field: impl Fn(Point) -> Point) -> Option<Step> {
    let k1 = field(p).normalized();
    if k1.length_squared() < 1e-12 {
        return None;
    }
    let k2 = field(p + k1 * (0.5 * step)).normalized();
    let k3 = field(p + k2 * (0.5 * step)).normalized();
    let k4 = field(p + k3 * step).normalized();
    let delta = (k1 + k2 * 2.0 + k3 * 2.0 + k4) / 6.0;
    let next = p + delta * step;
    (delta.length_squared() > 1e-12 && next.x.is_finite() && next.y.is_finite()).then_some(Step {
        end: next,
        first: k1,
        last: k4,
    })
}

#[cfg(test)]
fn unpack_paths(mut data: &[f64]) -> Vec<Vec<Point>> {
    assert!(data.iter().all(|x| x.is_finite()));
    let mut paths = Vec::new();
    while !data.is_empty() {
        let count = data[0] as usize;
        assert!(count >= 2);
        let (points, remain) = data[1..].split_at(count * 2);
        paths.push(
            points
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&[x, y]| Point::new(x, y))
                .collect(),
        );
        data = remain;
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Kind;

    #[test]
    fn electromagnetic_combines_electric_and_magnetic_sections() {
        assert!(electromagnetic(&[], 24).is_empty());
        let charge = Element {
            kind: Kind::Charge,
            a: Point::new(-100.0, 0.0),
            charge: 1.0,
            ..Element::default()
        };
        let wire = Element {
            kind: Kind::VerticalWire,
            a: Point::new(100.0, 0.0),
            current: 1.0,
            ..Element::default()
        };
        let combined = electromagnetic(&[charge, wire], 24);
        let electric_len = combined[0] as usize;
        assert_eq!(
            &combined[1..1 + electric_len],
            electric(&[charge], 24).as_slice()
        );
        assert_eq!(
            &combined[1 + electric_len..],
            magnetic(&[wire], 12).as_slice()
        );
    }
}
