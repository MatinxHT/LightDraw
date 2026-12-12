// SPDX-License-Identifier: GPL-3.0-only

//! Marching squares on the vector potential A_z of perpendicular wires.
//! Equal differences in A_z enclose equal magnetic flux. Each grid edge gets
//! one integer ID so adjacent cells join exactly, even at large coordinates.

use super::append_path;
use crate::{Element, Point};
use std::f64::consts::TAU;

const NONE: usize = usize::MAX;
const INNER_RADIUS: f64 = 28.0;

pub(super) fn trace(
    wires: &[&Element],
    center: Point,
    extent: f64,
    density: usize,
    output: &mut Vec<f64>,
) {
    let levels = ((density / 2).max(3) * wires.len()).clamp(4, 96);
    if let [wire] = wires {
        // For a single wire the contours are known exactly.
        for i in 0..levels {
            let t = i as f64 / (levels - 1) as f64;
            let radius = INNER_RADIUS * (extent / INNER_RADIUS).powf(t);
            let step = TAU * wire.current.signum() / 192.0;
            let mut path: Vec<Point> = (0..192)
                .map(|j| wire.a + Point::angle(j as f64 * step) * radius)
                .collect();
            path.push(path[0]);
            append_path(output, &path);
        }
        return;
    }

    let potential = |p: Point| -> f64 {
        wires
            .iter()
            .map(|w| -0.5 * w.current * (p - w.a).length_squared().max(25.0).ln())
            .sum()
    };
    // Use an even cell count to put the scene center on a grid vertex.
    let cap = (2_000_000.0 / wires.len() as f64).sqrt() as usize;
    let cells = (density * 16).clamp(128, 384).min(cap) & !1;
    let side = cells + 1;
    let spacing = 2.0 * extent / cells as f64;
    let min = center - Point::new(extent, extent);
    let mut values = Vec::with_capacity(side * side);
    let mut lower = f64::INFINITY;
    let mut upper = f64::NEG_INFINITY;
    for y in 0..side {
        for x in 0..side {
            let v = potential(min + Point::new(x as f64, y as f64) * spacing);
            values.push(v);
            if x == 0 || y == 0 || x == cells || y == cells {
                lower = lower.min(v);
                upper = upper.max(v);
            }
        }
    }
    // Limit the range near wire singularities, leaving enough levels for
    // contours extending across the entire scene.
    for wire in wires {
        for i in 0..32 {
            let v = potential(wire.a + Point::angle(TAU * i as f64 / 32.0) * INNER_RADIUS);
            lower = lower.min(v);
            upper = upper.max(v);
        }
    }
    if upper - lower < 1e-12 {
        return;
    }

    let grid = Grid {
        values,
        min,
        side,
        spacing,
    };
    let mut next = vec![NONE; 2 * side * side];
    let mut incoming = vec![false; next.len()];
    let mut starts = Vec::new();
    let targets: Vec<_> = (1..=levels)
        .map(|level| lower + (upper - lower) * level as f64 / (levels + 1) as f64)
        .collect();
    let candidates = grid.active_cells(&targets);
    for target in targets {
        starts.clear();
        incoming.fill(false);
        grid.segments(target, &candidates, |a, b| {
            next[a] = b;
            incoming[b] = true;
            starts.push(a);
        });

        // Start open paths at the boundary first. Remaining paths are cycles.
        for closed in [false, true] {
            for &start in &starts {
                if next[start] == NONE || incoming[start] != closed {
                    continue;
                }
                let mut path = vec![grid.interpolate(start, target)];
                let mut edge = start;
                while next[edge] != NONE {
                    edge = std::mem::replace(&mut next[edge], NONE);
                    let p = grid.interpolate(edge, target);
                    if path.last() != Some(&p) {
                        path.push(p);
                    }
                }
                append_path(output, &path);
            }
        }
    }
}

struct Grid {
    values: Vec<f64>,
    min: Point,
    side: usize,
    spacing: f64,
}

impl Grid {
    fn interpolate(&self, edge: usize, target: f64) -> Point {
        let start = edge / 2;
        let horizontal = edge.is_multiple_of(2);
        let end = start + if horizontal { 1 } else { self.side };
        let v = self.values[start];
        let t = ((target - v) / (self.values[end] - v)).clamp(0.0, 1.0);
        let x = (start % self.side) as f64;
        let y = (start / self.side) as f64;
        let delta = if horizontal {
            Point::new(x + t, y)
        } else {
            Point::new(x, y + t)
        };
        self.min + delta * self.spacing
    }

    // Classify vertices only once. A cell whose four corners lie between the
    // same pair of levels can never intersect any of the requested contours.
    fn active_cells(&self, targets: &[f64]) -> Vec<usize> {
        let bands: Vec<_> = self
            .values
            .iter()
            .map(|v| targets.partition_point(|t| t <= v) as u8)
            .collect();
        let side = self.side;
        let mut result = Vec::new();
        for y in 0..side - 1 {
            for x in 0..side - 1 {
                let i = y * side + x;
                let band = bands[i];
                if bands[i + 1] != band || bands[i + side] != band || bands[i + side + 1] != band {
                    result.push(i);
                }
            }
        }
        result
    }

    fn segments(&self, target: f64, candidates: &[usize], mut connect: impl FnMut(usize, usize)) {
        let side = self.side;
        for &i in candidates {
            let v = &self.values[i..=i + side + 1];
            // Counter-clockwise from bottom left.
            let [a, b, c, d] = [v[0], v[1], v[side + 1], v[side]];
            let mask = (a >= target) as u8
                | (((b >= target) as u8) << 1)
                | (((c >= target) as u8) << 2)
                | (((d >= target) as u8) << 3);
            let edges = [2 * i, 2 * i + 3, 2 * (i + side), 2 * i + 1];
            let mut add = |from: usize, to: usize| {
                // B = (∂A/∂y, -∂A/∂x). Keep high A on the left.
                if mask & (1 << from) != 0 {
                    connect(edges[from], edges[to]);
                } else {
                    connect(edges[to], edges[from]);
                }
            };
            match mask {
                1 | 14 => add(3, 0),
                2 | 13 => add(0, 1),
                3 | 12 => add(3, 1),
                4 | 11 => add(1, 2),
                6 | 9 => add(0, 2),
                7 | 8 => add(2, 3),
                5 | 10 => {
                    // Disambiguate the two possible connections at saddles
                    // using the bilinear interpolant's asymptotic decider.
                    if (a - target) * (c - target) > (b - target) * (d - target) {
                        add(0, 1);
                        add(2, 3);
                    } else {
                        add(3, 0);
                        add(1, 2);
                    }
                }
                _ => (),
            }
        }
    }
}
