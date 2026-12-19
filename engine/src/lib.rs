// SPDX-License-Identifier: GPL-3.0-only

//! LightDraw's simulation kernel. All positions and distances are in mm.
mod fields;
mod optics;

use std::cell::{Cell, RefCell};
use std::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Point {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
    pub fn angle(radians: f64) -> Self {
        Self::new(radians.cos(), radians.sin())
    }
    pub fn dot(self, other: Self) -> f64 {
        self.x * other.x + self.y * other.y
    }
    pub fn cross(self, other: Self) -> f64 {
        self.x * other.y - self.y * other.x
    }
    pub fn length_squared(self) -> f64 {
        self.dot(self)
    }
    pub fn length(self) -> f64 {
        self.length_squared().sqrt()
    }
    pub fn distance(self, other: Self) -> f64 {
        (self - other).length()
    }
    pub fn normalized(self) -> Self {
        let length = self.length();
        if length <= 1e-12 {
            Self::default()
        } else {
            self / length
        }
    }
    pub fn perp(self) -> Self {
        Self::new(-self.y, self.x)
    }
    pub fn reflect(self, unit_normal: Self) -> Self {
        self - unit_normal * (2.0 * self.dot(unit_normal))
    }
    pub fn rotate(self, radians: f64) -> Self {
        let (sin, cos) = radians.sin_cos();
        Self::new(self.x * cos - self.y * sin, self.x * sin + self.y * cos)
    }
}

impl Add for Point {
    type Output = Self;
    fn add(self, p: Self) -> Self {
        Self::new(self.x + p.x, self.y + p.y)
    }
}
impl Sub for Point {
    type Output = Self;
    fn sub(self, p: Self) -> Self {
        Self::new(self.x - p.x, self.y - p.y)
    }
}
impl Neg for Point {
    type Output = Self;
    fn neg(self) -> Self {
        Self::new(-self.x, -self.y)
    }
}
impl Mul<f64> for Point {
    type Output = Self;
    fn mul(self, n: f64) -> Self {
        Self::new(self.x * n, self.y * n)
    }
}
impl Mul<Point> for f64 {
    type Output = Point;
    fn mul(self, p: Point) -> Point {
        p * self
    }
}
impl Div<f64> for Point {
    type Output = Self;
    fn div(self, n: f64) -> Self {
        Self::new(self.x / n, self.y / n)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    PointSource,
    Beam,
    Mirror,
    Splitter,
    ConcaveMirror,
    ConvexMirror,
    Screen,
    Aperture,
    Grating,
    ConcaveGrating,
    ConvexLens,
    ConcaveLens,
    Charge,
    Plate,
    Wire,
    VerticalWire,
    Loop,
    VerticalLoop,
    CircleGlass,
    Prism,
    Slab,
    CircleBlocker,
    TransmissionGrating,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dispersion {
    None,
    Normal,
    Anomalous,
}

#[derive(Clone, Copy, Debug)]
pub struct Element {
    pub kind: Kind,
    pub a: Point,
    pub b: Point,
    pub composite: bool,
    pub hidden: bool,
    pub dispersion: Dispersion,
    pub level: u8,
    pub angle: f64,
    pub spread: f64,
    pub wavelength: f64,
    pub opening: f64,
    pub grooves: f64,
    pub focal: f64,
    pub arc: f64,
    pub charge: f64,
    pub potential: f64,
    pub current: f64,
    pub radius: f64,
    pub refractive_index: f64,
    pub thickness: f64,
    pub transmission: f64,
}

impl Default for Element {
    fn default() -> Self {
        Self {
            kind: Kind::PointSource,
            a: Point::default(),
            b: Point::default(),
            composite: false,
            hidden: false,
            dispersion: Dispersion::None,
            level: 5,
            angle: 0.,
            spread: 360.,
            wavelength: 580.,
            opening: 60.,
            grooves: 600.,
            focal: 300.,
            arc: 180.,
            charge: 1.,
            potential: 0.,
            current: 1.,
            radius: 80.,
            refractive_index: 1.5,
            thickness: 80.,
            transmission: 0.5,
        }
    }
}

// Typed array interface shared with src/simulation/engine.ts. Rust owns both allocations.
// JS writes between prepare and simulate, then copies output before the next call.
const STRIDE: usize = 20;
fn decode(row: &[f64]) -> Option<Element> {
    use Kind::*;
    const KINDS: [Kind; 23] = [
        PointSource,
        Beam,
        Mirror,
        Splitter,
        ConcaveMirror,
        ConvexMirror,
        Screen,
        Aperture,
        Grating,
        ConcaveGrating,
        ConvexLens,
        ConcaveLens,
        Charge,
        Plate,
        Wire,
        VerticalWire,
        Loop,
        VerticalLoop,
        CircleGlass,
        Prism,
        Slab,
        CircleBlocker,
        TransmissionGrating,
    ];
    if row.iter().any(|n| !n.is_finite()) {
        return None;
    }
    Some(Element {
        kind: *KINDS.get(row[0] as usize)?,
        a: Point::new(row[1], row[2]),
        b: Point::new(row[3], row[4]),
        composite: row[5] != 0.,
        hidden: row[6] != 0.,
        dispersion: *[Dispersion::None, Dispersion::Normal, Dispersion::Anomalous]
            .get(row[7] as usize)?,
        level: row[8] as u8,
        angle: row[9],
        spread: row[10],
        wavelength: row[11],
        opening: row[12],
        grooves: row[13],
        focal: row[14],
        arc: row[15],
        charge: row[16],
        potential: row[17],
        current: row[18],
        radius: row[19],
        // Optical parameters share slots with the mutually exclusive field modes.
        refractive_index: row[16],
        thickness: row[17],
        transmission: row[18],
    })
}

thread_local! {
    static CAPPED: Cell<bool> = const { Cell::new(false) };
    static INPUT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare(count: usize) -> *mut f64 {
    INPUT.with_borrow_mut(|input| {
        input.resize(count.min(100_000) * STRIDE, 0.0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn simulate(mode: u32, density: usize) -> usize {
    let elements = INPUT.with_borrow(|input| {
        input
            .as_chunks::<STRIDE>()
            .0
            .iter()
            .map(|row| decode(row))
            .collect::<Option<Vec<_>>>()
    });
    let (result, capped) = match (mode, elements) {
        (0, Some(items)) => optics::trace(&items, density.clamp(1, 1000)),
        (1, Some(items)) => (fields::electric(&items, density.clamp(8, 96)), false),
        (2, Some(items)) => (fields::magnetic(&items, density.clamp(4, 48)), false),
        _ => (vec![f64::NAN], false),
    };
    let length = result.len();
    CAPPED.set(capped);
    OUTPUT.set(result);
    length
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const f64 {
    OUTPUT.with_borrow(|data| data.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn capped() -> bool {
    CAPPED.get()
}
