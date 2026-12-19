// SPDX-License-Identifier: GPL-3.0-only

use super::*;

fn near(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-7, "{actual} != {expected}");
}

fn beam(y: f64) -> Element {
    Element {
        kind: Kind::Beam,
        a: Point::new(-100.0, y + 10.0),
        b: Point::new(-100.0, y - 10.0),
        wavelength: 580.0,
        ..Element::default()
    }
}

fn plane(kind: Kind, x: f64) -> Element {
    Element {
        kind,
        a: Point::new(x, -100.0),
        b: Point::new(x, 100.0),
        focal: 300.0,
        grooves: 600.0,
        ..Element::default()
    }
}

fn segments(elements: &[Element], count: usize) -> Vec<[f64; STRIDE]> {
    let (data, _) = trace(elements, count);
    assert!(data.iter().all(|value| value.is_finite()));
    let (rows, remainder) = data.as_chunks::<STRIDE>();
    assert!(remainder.is_empty());
    rows.to_vec()
}

fn direction(segment: &[f64; STRIDE]) -> Point {
    Point::new(segment[2] - segment[0], segment[3] - segment[1]).normalized()
}

fn axis_intercept(segment: &[f64; STRIDE]) -> f64 {
    let d = direction(segment);
    segment[0] - segment[1] * d.x / d.y
}

#[test]
fn point_source_covers_circle_once_or_includes_both_fan_edges() {
    let source = Element {
        kind: Kind::PointSource,
        angle: 90.0,
        spread: 360.0,
        ..Element::default()
    };
    let circle = segments(&[source], 1);
    assert_eq!(circle.len(), 8);
    for (i, ray) in circle.iter().enumerate() {
        let angle = 90.0 + 45.0 * i as f64;
        near(
            direction(ray).distance(Point::angle(angle.to_radians())),
            0.0,
        );
    }
    let fan = segments(
        &[Element {
            spread: 60.0,
            ..source
        }],
        11,
    );
    near(direction(&fan[0]).x, 0.5);
    near(direction(&fan[5]).x, 0.0);
    near(direction(&fan[10]).x, -0.5);
}

#[test]
fn nearest_visible_surface_reflects_and_screen_terminates() {
    let mut mirror = plane(Kind::Mirror, 0.0);
    let screen = plane(Kind::Screen, 30.0);
    let reflected = segments(&[beam(0.0), screen, mirror], 1);
    assert_eq!(reflected.len(), 2);
    near(reflected[0][2], 0.0);
    near(direction(&reflected[1]).x, -1.0);
    mirror.hidden = true;
    let blocked = segments(&[beam(0.0), screen, mirror], 1);
    assert_eq!(blocked.len(), 1);
    near(blocked[0][2], 30.0);
}

#[test]
fn touching_surfaces_are_independent_of_editor_insertion_order() {
    let source = beam(0.0);
    let mirror = plane(Kind::Mirror, 0.0);
    let screen = plane(Kind::Screen, 0.0);
    let expected = segments(&[source, mirror], 1);
    assert_eq!(segments(&[source, mirror, screen], 1), expected);
    assert_eq!(segments(&[source, screen, mirror], 1), expected);
}

#[test]
fn splitter_conserves_intensity_and_reflects_across_diagonal() {
    let splitter = Element {
        a: Point::new(-50.0, -50.0),
        b: Point::new(50.0, 50.0),
        ..plane(Kind::Splitter, 0.0)
    };
    let rays = segments(&[beam(0.0), splitter], 1);
    assert_eq!(rays.len(), 3);
    near(direction(&rays[1]).y, 1.0);
    near(direction(&rays[2]).x, 1.0);
    near(rays[1][5], 0.5);
    near(rays[1][5] + rays[2][5], rays[0][5]);
}

#[test]
fn aperture_clips_beam_leaving_central_ray() {
    let aperture = Element {
        opening: 10.0,
        ..plane(Kind::Aperture, 0.0)
    };
    let rays = segments(&[beam(0.0), aperture, plane(Kind::Screen, 80.0)], 3);
    assert_eq!(rays.len(), 3);
    near(rays[0][2], 0.0);
    near(rays[1][2], 80.0);
    near(rays[2][2], 0.0);
}

#[test]
fn thin_lens_focus_is_signed_and_reciprocal() {
    let mut lens = plane(Kind::ConvexLens, 0.0);
    let rays = segments(&[beam(20.0), lens], 1);
    near(axis_intercept(&rays[1]), 300.0);
    let reverse = Element {
        angle: 180.0,
        a: Point::new(100.0, 30.0),
        b: Point::new(100.0, 10.0),
        ..beam(20.0)
    };
    near(axis_intercept(&segments(&[reverse, lens], 1)[1]), -300.0);
    lens.kind = Kind::ConcaveLens;
    near(axis_intercept(&segments(&[beam(20.0), lens], 1)[1]), -300.0);
}

#[test]
fn dispersion_splits_composite_only_once_and_reverses_with_mode() {
    let source = Element {
        composite: true,
        ..beam(30.0)
    };
    let mut lens = Element {
        level: 5,
        dispersion: Dispersion::Normal,
        ..plane(Kind::ConvexLens, 0.0)
    };
    let rays = segments(&[source, lens], 1);
    assert_eq!(rays.len(), 4);
    near(rays[0][4], 580.0);
    for (ray, wavelength) in rays[1..].iter().zip(COMPONENTS) {
        near(ray[4], wavelength);
        near(axis_intercept(ray), 300.0 + 0.75 * (wavelength - 550.0));
    }
    let second = Element {
        level: lens.level,
        dispersion: lens.dispersion,
        ..plane(Kind::ConvexLens, 50.0)
    };
    assert_eq!(segments(&[source, lens, second], 1).len(), 7);
    lens.dispersion = Dispersion::Anomalous;
    near(axis_intercept(&segments(&[source, lens], 1)[1]), 375.0);
    lens.level = 0;
    assert_eq!(segments(&[source, lens], 1).len(), 2);
}

#[test]
fn spherical_mirrors_have_one_reflective_side_and_a_finite_arc() {
    let mut mirror = Element {
        kind: Kind::ConcaveMirror,
        a: Point::new(0.0, 0.0),
        b: Point::new(-200.0, 0.0),
        arc: 30.0,
        ..Element::default()
    };
    let rays = segments(&[beam(20.0), mirror], 1);
    assert_eq!(rays.len(), 2);
    assert!(direction(&rays[1]).y < 0.0);
    assert_eq!(segments(&[beam(60.0), mirror], 1).len(), 1);
    mirror.kind = Kind::ConvexMirror;
    assert_eq!(segments(&[beam(20.0), mirror], 1).len(), 1);
    mirror.b.x = 200.0;
    let rays = segments(&[beam(20.0), mirror], 1);
    assert!(direction(&rays[1]).y > 0.0);
    mirror.kind = Kind::ConcaveMirror;
    assert_eq!(segments(&[beam(20.0), mirror], 1).len(), 1);
}

#[test]
fn grating_uses_real_wavelength_and_omits_evanescent_orders() {
    let source = Element {
        wavelength: 589.0,
        ..beam(0.0)
    };
    let grating = plane(Kind::Grating, 0.0);
    let rays = segments(&[source, grating], 1);
    assert_eq!(rays.len(), 6); // incident and orders 0, ±1, ±2
    near(rays[1][5], 0.9);
    for ray in &rays[2..] {
        let order = if ray[5] == 0.5 { 1.0 } else { 2.0 };
        assert!(direction(ray).x < 0.0);
        near(direction(ray).y.abs(), order * 589e-6 * 600.0);
    }
}

#[test]
fn curved_grating_preserves_mixed_zero_order_and_uses_local_normal() {
    let source = Element {
        composite: true,
        ..beam(20.0)
    };
    let grating = Element {
        kind: Kind::ConcaveGrating,
        a: Point::new(0.0, 0.0),
        b: Point::new(-200.0, 0.0),
        arc: 30.0,
        grooves: 600.0,
        ..Element::default()
    };
    let rays = segments(&[source, grating], 1);
    assert_eq!(rays[1..].iter().filter(|ray| ray[4] == 580.0).count(), 1);
    let normal = (Point::new(rays[0][2], rays[0][3]) - grating.b).normalized();
    near(
        direction(&rays[1]).distance(direction(&rays[0]).reflect(normal)),
        0.0,
    );
    for wavelength in COMPONENTS {
        assert!(rays.iter().any(|ray| ray[4] == wavelength && ray[5] == 0.5));
    }
}

#[test]
fn facing_mirrors_and_branching_cavities_are_bounded() {
    let mirrors = [
        beam(0.0),
        plane(Kind::Mirror, -110.0),
        plane(Kind::Mirror, 0.0),
    ];
    assert_eq!(segments(&mirrors, 1).len(), 1 + MAX_INTERACTIONS as usize);
    let gratings = [
        beam(0.0),
        plane(Kind::Grating, -101.0),
        plane(Kind::Grating, -99.0),
    ];
    let (packed, _) = trace(&gratings, 1);
    assert_eq!(packed.len(), MAX_SEGMENTS * STRIDE);
    assert!(packed.into_iter().all(f64::is_finite));
}

fn lens_array(cols: usize, rows: usize) -> Vec<Element> {
    let mut scene = vec![Element {
        a: Point::new(-40., 0.),
        b: Point::new(-40., 40. * rows as f64),
        ..beam(0.)
    }];
    for col in 0..cols {
        for row in 0..rows {
            let x = 40. * col as f64;
            let y = 40. * row as f64;
            scene.push(Element {
                kind: Kind::ConvexLens,
                a: Point::new(x, y + 2.),
                b: Point::new(x, y + 38.),
                focal: 140.,
                ..Element::default()
            });
        }
    }
    scene
}

fn compare_index_to_scan(scene: &[Element], rays: impl Iterator<Item = Ray>) {
    let surfaces = Surface::collect(scene);
    let mut tree = bvh::Bvh::new(&surfaces);
    let mut budget = MAX_INTERSECTION_TESTS;
    for ray in rays {
        // The exact same surface and floating-point result must win even
        // when spatial sorting has changed the order of candidate visits.
        let key = |hit: Hit<'_>| (std::ptr::from_ref(hit.element), hit.distance, hit.tangent);
        let expected = surfaces
            .iter()
            .filter_map(|surface| surface.intersect(&ray, f64::MAX))
            .min_by(compare_hits)
            .map(key);
        assert_eq!(nearest_linear(&surfaces, &ray).map(key), expected);
        let actual = tree.nearest(&surfaces, &ray, &mut budget).unwrap().map(key);
        assert_eq!(
            actual, expected,
            "origin {:?}, direction {:?}",
            ray.origin, ray.direction
        );
    }
}

#[test]
fn indexed_hits_match_exhaustive_search_for_lines_arcs_and_openings() {
    let kinds = [
        Kind::Mirror,
        Kind::ConcaveMirror,
        Kind::ConvexMirror,
        Kind::Screen,
        Kind::ConcaveGrating,
        Kind::Aperture,
        Kind::Grating,
        Kind::Splitter,
        Kind::Slab,
        Kind::Prism,
        Kind::CircleGlass,
        Kind::CircleBlocker,
        Kind::TransmissionGrating,
    ];
    let mut scene = lens_array(14, 12);
    for (i, element) in scene.iter_mut().skip(1).enumerate() {
        element.kind = kinds[i % kinds.len()];
        element.b = element.a + Point::angle(i as f64 * 1.37) * (18. + (i % 70) as f64);
        element.arc = [1., 45., 179., 235., 359.9][i % 5];
        element.opening = 12.;
    }
    for origin in [
        Point::new(213., 137.),
        Point::new(0., 0.),
        Point::new(800., 77.),
    ] {
        let source = Element {
            a: origin,
            ..Element::default()
        };
        compare_index_to_scan(&scene, emit_source(&source, 2048));
    }
}

#[test]
fn index_keeps_endpoint_tolerance_distant_hits_and_document_tie_order() {
    let mut scene = vec![plane(Kind::Screen, 5000.); 128];
    scene[99] = plane(Kind::ConvexLens, 5000.);
    scene[100] = plane(Kind::ConcaveLens, 5000.);
    scene[127] = plane(Kind::Mirror, 5000.);
    let rays = || {
        [0., -100., 100. + EPSILON * 0.5, 100. + EPSILON * 2.]
            .into_iter()
            .map(|y| emit_source(&beam(y), 1).next().unwrap())
    };
    compare_index_to_scan(&scene, rays());
    scene.pop();
    compare_index_to_scan(&scene, rays());
    let surfaces = Surface::collect(&scene);
    let mut tree = bvh::Bvh::new(&surfaces);
    // All leaves overlap: finding one candidate does not justify returning it
    // after the remaining work budget has been exhausted.
    let mut budget = 24;
    assert!(
        tree.nearest(&surfaces, &rays().next().unwrap(), &mut budget)
            .is_err()
    );
}

#[test]
fn index_budgets_real_intersections_and_keeps_the_branching_cap() {
    let lenses = lens_array(32, 64);
    let rays = segments(&lenses, 1000);
    assert!(rays.len() > MAX_INTERSECTION_TESTS / (lenses.len() - 1));
    assert_eq!(rays.iter().filter(|s| s[0] == -40.).count(), 1000);

    let mut cavity = vec![plane(Kind::Screen, 5000.); INDEX_SURFACES];
    cavity.extend([
        beam(0.),
        plane(Kind::Grating, -101.),
        plane(Kind::Grating, -99.),
    ]);
    let (data, capped) = trace(&cavity, 1);
    assert!(capped);
    assert_eq!(data.len(), MAX_SEGMENTS * STRIDE);
}

#[test]
fn new_branches_follow_existing_pending_rays() {
    let scene = [
        beam(0.),
        plane(Kind::Splitter, 0.),
        plane(Kind::Mirror, -200.),
        plane(Kind::Screen, 50.),
    ];
    let rows = segments(&scene, 1);
    // The transmitted branch must hit the screen before the reflected ray
    // reaches the splitter for a second time.
    for (row, end_x) in rows.iter().zip([0., -200., 50., 0.]) {
        near(row[2], end_x);
    }
    assert!(rows.len() >= 4);
}

// cargo test --release --manifest-path engine/Cargo.toml trace_benchmark -- --ignored --nocapture
#[test]
#[ignore = "manual benchmark including index construction and complete path generation"]
fn trace_benchmark() {
    use std::{hint::black_box, time::Instant};
    for (cols, rows, density, repeats) in [
        (4, 1, 128, 200),
        (8, 4, 128, 60),
        (16, 8, 128, 20),
        (32, 32, 8, 25),
        (32, 32, 128, 6),
        (32, 32, 512, 2),
    ] {
        let scene = lens_array(cols, rows);
        let (data, _) = trace(&scene, density);
        let mut samples = [0.; 9];
        for sample in &mut samples {
            let start = Instant::now();
            for _ in 0..repeats {
                black_box(trace(black_box(&scene), density));
            }
            *sample = start.elapsed().as_secs_f64() * 1e6 / repeats as f64;
        }
        samples.sort_unstable_by(f64::total_cmp);
        println!(
            "{cols} x {rows} lenses, {density} rays, {} segments: {:.1} µs",
            data.len() / STRIDE,
            samples[4]
        );
    }
}

#[test]
fn slab_obeys_snell_at_both_faces_for_either_endpoint_order() {
    let mut slab = Element {
        thickness: 40.,
        ..plane(Kind::Slab, 0.)
    };
    let source = Element {
        angle: 30.,
        ..beam(-40.)
    };
    for _ in 0..2 {
        let paths = segments(&[source, slab], 1);
        assert_eq!(paths.len(), 3);
        near(paths[0][2], -20.);
        near(paths[1][2], 20.);
        near(direction(&paths[1]).y, 0.5 / 1.5);
        near(direction(&paths[2]).distance(direction(&paths[0])), 0.);
        std::mem::swap(&mut slab.a, &mut slab.b);
    }
}

#[test]
fn internal_source_reflects_above_critical_angle_and_escapes_below_it() {
    let slab = Element {
        thickness: 40.,
        ..plane(Kind::Slab, 0.)
    };
    let source = Element {
        angle: 45.,
        a: Point::new(0., -1.),
        b: Point::new(0., 1.),
        ..beam(0.)
    };
    let paths = segments(&[source, slab], 1);
    near(paths[0][2], 20.);
    near(paths[1][2], -20.);
    near(direction(&paths[1]).x, -direction(&paths[0]).x);
    near(direction(&paths[1]).y, direction(&paths[0]).y);
    let paths = segments(
        &[
            Element {
                angle: 30.,
                ..source
            },
            slab,
        ],
        1,
    );
    assert_eq!(paths.len(), 2);
    near(direction(&paths[1]).y, 0.75);
}

#[test]
fn circular_interfaces_refract_twice_skip_tangency_and_obey_bypass() {
    let disk = Element {
        kind: Kind::CircleGlass,
        radius: 50.,
        ..Element::default()
    };
    let paths = segments(&[beam(25.), disk], 1);
    assert_eq!(paths.len(), 3);
    near(paths[0][2], -25. * 3_f64.sqrt());
    near(Point::new(paths[1][2], paths[1][3]).length(), 50.);
    assert!(direction(&paths[2]).y < 0.);
    near(direction(&paths[2]).length(), 1.);
    assert_eq!(segments(&[beam(50.), disk], 1), segments(&[beam(50.)], 1));
    assert_eq!(
        segments(
            &[
                beam(0.),
                Element {
                    hidden: true,
                    ..disk
                }
            ],
            1
        ),
        segments(&[beam(0.)], 1)
    );
    let stop = Element {
        kind: Kind::CircleBlocker,
        ..disk
    };
    let paths = segments(&[beam(0.), stop], 1);
    assert_eq!(paths.len(), 1);
    near(paths[0][2], -50.);
}

#[test]
fn prism_at_minimum_deviation_splits_once_and_reverses_color_order() {
    let source = Element {
        angle: 30. - 0.75_f64.asin().to_degrees(),
        composite: true,
        ..beam(23.)
    };
    let mut prism = Element {
        kind: Kind::Prism,
        radius: 50.,
        angle: -90.,
        ..Element::default()
    };
    let paths = segments(&[source, prism], 1);
    assert_eq!(paths.len(), 3);
    near(direction(&paths[1]).y, 0.);
    near(direction(&paths[2]).y, -direction(&paths[0]).y);
    for mode in [Dispersion::Normal, Dispersion::Anomalous] {
        prism.dispersion = mode;
        let paths = segments(&[source, prism], 1);
        assert_eq!(paths.len(), 7);
        near(paths[4][4], 450.);
        near(paths[6][4], 650.);
        near(direction(&paths[5]).y, -direction(&paths[0]).y);
        assert_eq!(
            direction(&paths[4]).y > direction(&paths[6]).y,
            mode == Dispersion::Normal
        );
    }
}
