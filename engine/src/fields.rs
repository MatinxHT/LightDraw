// SPDX-License-Identifier: GPL-3.0-only

//! Lengths are measured in mm. Both kinds of field line are packed in the
//! physical direction, including lines integrated backwards from a sink.
//! A path starts with its point count followed by interleaved x, y coordinates.
//! A count of zero introduces a magnetic sample (x, y, signed Bz in teslas).

use crate::Point;

mod contours;
mod electric;
mod magnetic;

pub use electric::electric;
pub use magnetic::magnetic;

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
