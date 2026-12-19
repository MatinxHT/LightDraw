// SPDX-License-Identifier: GPL-3.0-only

//! Balanced bounding volume hierarchy over the finite optical surfaces.
//! Built once per trace. Only the index array is permuted, so equal-distance
//! hits can still be resolved in original document order.

use super::{EPSILON, Hit, Point, Ray, Shape, Surface, compare_hits};

const LEAF_SIZE: usize = 8;

#[derive(Clone, Copy)]
struct Bounds {
    low: Point,
    high: Point,
}

impl Bounds {
    fn pair(a: Point, b: Point) -> Self {
        Self {
            low: Point::new(a.x.min(b.x), a.y.min(b.y)),
            high: Point::new(a.x.max(b.x), a.y.max(b.y)),
        }
    }

    fn surface(surface: &Surface<'_>) -> Self {
        let element = surface.element;
        let mut bounds = match surface.shape {
            Shape::Line {
                midpoint,
                tangent,
                half_length,
            } => {
                let half = tangent * half_length;
                Self::pair(midpoint - half, midpoint + half)
            }
            Shape::Circle => {
                let half = Point::new(element.radius, element.radius);
                Self::pair(element.a - half, element.a + half)
            }
            Shape::Arc {
                radius,
                axis,
                min_cos,
            } => {
                // Extrema occur at the two endpoints or a cardinal direction
                // belonging to this arc. Bounding the whole circle instead can
                // make short, shallow mirrors overlap most of the workspace.
                let center = element.b;
                let middle = center + axis * (radius * min_cos);
                let half = axis.perp() * (radius * (1. - min_cos * min_cos).sqrt());
                let mut bounds = Self::pair(middle - half, middle + half);
                if axis.x >= min_cos {
                    bounds.high.x = center.x + radius;
                }
                if -axis.x >= min_cos {
                    bounds.low.x = center.x - radius;
                }
                if axis.y >= min_cos {
                    bounds.high.y = center.y + radius;
                }
                if -axis.y >= min_cos {
                    bounds.low.y = center.y - radius;
                }
                bounds
            }
        };
        // Cover the exact test's endpoint tolerance and roundoff at 10^9 mm.
        let pad = Point::new(256. * EPSILON, 256. * EPSILON);
        bounds.low = bounds.low - pad;
        bounds.high = bounds.high + pad;
        bounds
    }

    fn union(self, other: Self) -> Self {
        Self {
            low: Point::new(self.low.x.min(other.low.x), self.low.y.min(other.low.y)),
            high: Point::new(self.high.x.max(other.high.x), self.high.y.max(other.high.y)),
        }
    }

    // Slab intersections. Keep the half-line unbounded: OPEN_RAY_LENGTH is
    // only a display length for rays that hit nothing.
    fn entry(self, origin: Point, inverse: Point) -> f64 {
        let mut a = self.low - origin;
        let mut b = self.high - origin;
        if inverse.x < 0. {
            std::mem::swap(&mut a.x, &mut b.x);
        }
        if inverse.y < 0. {
            std::mem::swap(&mut a.y, &mut b.y);
        }
        // At a boundary, 0 * infinity on a parallel axis yields NaN. Rust's
        // max/min keep the other operand, leaving that axis unrestricted.
        let near = 0_f64.max(a.x * inverse.x).max(a.y * inverse.y);
        let far = f64::INFINITY.min(b.x * inverse.x).min(b.y * inverse.y);
        if near <= far { near } else { f64::INFINITY }
    }
}

enum Contents {
    Leaf(std::ops::Range<usize>),
    Branch(usize, usize),
}

struct Node {
    bounds: Bounds,
    contents: Contents,
}

fn build(nodes: &mut Vec<Node>, boxes: &[Bounds], indices: &mut [usize], start: usize) -> usize {
    let bounds = indices[1..]
        .iter()
        .fold(boxes[indices[0]], |b, &i| b.union(boxes[i]));
    let contents = if indices.len() <= LEAF_SIZE {
        Contents::Leaf(start..start + indices.len())
    } else {
        let size = bounds.high - bounds.low;
        let mid = indices.len() / 2;
        indices.select_nth_unstable_by(mid, |&a, &b| {
            let a = boxes[a].low + boxes[a].high;
            let b = boxes[b].low + boxes[b].high;
            if size.x >= size.y {
                a.x.total_cmp(&b.x).then_with(|| a.y.total_cmp(&b.y))
            } else {
                a.y.total_cmp(&b.y).then_with(|| a.x.total_cmp(&b.x))
            }
        });
        let (left, right) = indices.split_at_mut(mid);
        Contents::Branch(
            build(nodes, boxes, left, start),
            build(nodes, boxes, right, start + mid),
        )
    };
    nodes.push(Node { bounds, contents });
    nodes.len() - 1
}

pub(super) struct Bvh {
    nodes: Vec<Node>,
    order: Vec<usize>,
    stack: Vec<(usize, f64)>,
}

impl Bvh {
    pub(super) fn new(surfaces: &[Surface<'_>]) -> Self {
        let boxes: Vec<_> = surfaces.iter().map(Bounds::surface).collect();
        let mut order: Vec<_> = (0..surfaces.len()).collect();
        let mut nodes = Vec::with_capacity(2 * order.len().div_ceil(LEAF_SIZE).next_power_of_two());
        build(&mut nodes, &boxes, &mut order, 0);
        Self {
            nodes,
            order,
            stack: Vec::new(),
        }
    }

    pub(super) fn nearest<'a>(
        &mut self,
        surfaces: &[Surface<'a>],
        ray: &Ray,
        budget: &mut usize,
    ) -> Result<Option<Hit<'a>>, ()> {
        let inverse = Point::new(1. / ray.direction.x, 1. / ray.direction.y);
        let mut best: Option<(usize, Hit<'a>)> = None;
        let mut distance = f64::MAX;
        self.stack.clear();
        self.stack.push((self.nodes.len() - 1, 0.));
        while let Some((node, near)) = self.stack.pop() {
            if near > distance {
                continue;
            }
            match &self.nodes[node].contents {
                Contents::Leaf(range) => {
                    *budget = budget.checked_sub(range.len()).ok_or(())?;
                    for &i in &self.order[range.clone()] {
                        if let Some(hit) = surfaces[i].intersect(ray, distance)
                            && best.as_ref().is_none_or(|(j, previous)| {
                                compare_hits(&hit, previous).then(i.cmp(j)).is_lt()
                            })
                        {
                            distance = hit.distance;
                            best = Some((i, hit));
                        }
                    }
                }
                Contents::Branch(left, right) => {
                    *budget = budget.checked_sub(2).ok_or(())?;
                    let candidate =
                        |&i: &usize| (i, self.nodes[i].bounds.entry(ray.origin, inverse));
                    let mut a = candidate(left);
                    let mut b = candidate(right);
                    if a.1 < b.1 {
                        std::mem::swap(&mut a, &mut b);
                    }
                    // Visit the nearer child first, then recheck the farther
                    // child against the improved distance when it is popped.
                    if a.1 <= distance {
                        self.stack.push(a);
                    }
                    if b.1 <= distance {
                        self.stack.push(b);
                    }
                }
            }
        }
        Ok(best.map(|(_, hit)| hit))
    }
}
