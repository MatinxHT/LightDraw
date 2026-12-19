# LightDraw user guide

[Open LightDraw](https://lightdraw.martinphysics.club/) · [Back to README](../README.en.md) · [简体中文](guide.md)

LightDraw runs in your browser. Switch between **Optics**, **Electrostatics** and **Magnetostatics** at the top. Each canvas keeps its own scene, view and undo history when you switch. Save each scene you want to keep before closing the page.

## Try three experiments

Each canvas starts with an editable example. Select an element, change one value in **Properties** and watch the canvas. Undo the change to compare the two results. Click the scene name in the toolbar to open **Examples** and reload a scene.

### Where does each colour come into focus?

1. Open **Lens dispersion** in **Optics**. A parallel beam on the left separates into blue, green and red rays after passing through the lens. The vertical line on the right is a screen.
2. Select the convex lens. Keep the example's focal length of 280 mm and dispersion level of 6. Blue light focuses closest to the lens and red light farthest away. With **Grid** on, the three horizontal coordinates are approximately 91, 175 and 259 mm.
3. Change **Dispersion** from **Normal** to **Anomalous**. The red and blue focal points swap places while the green one stays put. Choose **None** to see one yellow beam converge at x = 175 mm.

### How do field lines change for charges of the same sign?

In the **Electric dipole** example in **Electrostatics**, field lines run from the positive red charge on the left towards the negative blue charge on the right. Select the right charge and change its value from −1 nC to 1 nC. Both charges are now positive. Watch how the lines between them bend outwards. In **Parallel plates**, drag the plates closer together to compare field lines in the middle and near the edges.

### What happens when one current reverses?

In the **Opposing currents** example in **Magnetostatics**, the left current points towards you and the right current points away. Select the right wire and change its current from −1 A to 1 A. Both currents now point the same way. Observe the field lines between the wires. Open **Planar loop** to see a magnetic field perpendicular to the canvas.

## Start from a blank canvas

Choose **New blank scene** to clear the current canvas. Select a tool from **Elements**. Point sources, charges and vertical wires take one click. For other elements, click once, move the pointer to preview the geometry, then click a second time to finish. Press `Esc` to cancel. The new element is automatically selected and the tool returns to **Select and move**.

| Tool | Placement and settings |
| --- | --- |
| Point source, Color point | Click to place. Point sources emit in all directions by default. Reduce the spread and rotate the source to aim a fan of rays |
| Parallel beam, Color beam | Click the two ends of the emitting segment. Rays travel perpendicular to it. For a beam pointing right, click the lower end first, then directly above it |
| Convex lens, Concave lens | Click the two ends. A convex lens converges a parallel beam and a concave lens spreads it out. New lenses have a 300 mm focal length |
| Mirror, Beam splitter | Click the two ends of the surface. Set transmission from 0% to 100%. The rest is reflected. Both start at 50% |
| Concave mirror, Convex mirror, Curved grating | Click the vertex, then the centre of curvature. Their separation gives the radius. The paraxial focal length has half that magnitude. The concave side faces the centre and the convex side faces away |
| Screen, Aperture | Click the two ends. A screen stops incoming rays. An aperture leaves an adjustable central opening |
| Disk stop, Glass disk | Click the centre and a point on the rim. The stop blocks rays. The glass disk refracts them at entry and exit |
| Prism | Click the centre and any vertex of the equilateral triangle. Edit the circumradius and angle to resize and rotate it |
| Glass slab | Click both ends of its centreline, then set the thickness. All four faces refract light |
| Reflection grating, Transmission grating | Click the two ends. The transmitted zero order continues straight ahead. Plane and curved gratings both let you set the groove density, initially 600 lines/mm |
| Charge, Plate | Click once for a point charge in nC. Click the two ends of a plate and set its potential in V. Use 0 V for a grounded plate |
| Wire, Vertical wire | For a wire in the plane, positive current flows from the first click to the second. Click once for a perpendicular wire with positive current pointing out of the canvas |
| Loop, Vertical loop | Click the centre and then a point on the circle. The second point also sets the orientation of a vertical loop. Current is measured in A. Change its sign to reverse direction |

Use **Spectrum** to switch between **Mono** and **Composite**. Monochromatic sources start at 580 nm. **Color point** and **Color beam** combine equal amounts of 450, 550 and 650 nm light. They appear yellow before dispersion. To separate the colours, direct a **Color beam** at a convex lens with dispersion enabled or at a grating.

### Explore refraction and total internal reflection

- In **Prism dispersion**, blue light bends more than red under normal dispersion. Switch to anomalous dispersion and check the order of the colours on the screen.
- In **Total internal reflection**, the beam starts inside the slab at 65° to the normal of the long faces. At an index of 1.5 the critical angle is about 41.81° and the beam reflects twice. Set **Index (n)** to 1.05. The critical angle increases to about 72.25° and the beam exits through the top.
- In **Glass disk focus**, shorten the parallel source and compare where the outer and near-axis rays converge.

All three glass tools support refractive indices from 1 to 4 and adjustable dispersion. With dispersion enabled, the index and critical angle refer to 550 nm. Leave a gap between glass elements so their boundaries do not touch or overlap.

## Edit and navigate

The **Elements** panel is on the left, with **Properties** and **Scene** on the right. Close the panels to make room on the canvas. Use the buttons in the upper corners of the canvas to reopen them. On small screens, you can also switch panels using **Elements** and **Properties** at the bottom.

| Goal | Action |
| --- | --- |
| Select and move | Use **Select and move**, then drag the element itself. If elements overlap, select one by name in the **Scene** list on the right. Double-click its name to return to **Properties** |
| Rotate and resize | Drag the white handle at the end of the dashed line to rotate. Set precise coordinates, angles, lengths and radii in **Properties**. Press `Enter` or leave the field to apply a value. Press `Esc` to discard the current input |
| Select multiple elements | Hold `Shift` and click each element to add or remove it. Hold `Shift` and drag from empty space to add all elements fully inside the box |
| Group optical elements | Select several elements and choose **Group**. Click any member to select the group and move the members together. Use **Primary** to set the pivot for rotation. Choose **Ungroup** to edit them individually |
| Compare optical paths | Turn on **Bypass optics**. The selected components fade and rays pass through them. Light sources stay active |
| Delete | Press `Delete` to remove the entire selection. To remove just one element, choose **Erase** and click it |
| Pan | Drag empty space in selection mode or choose **Pan**. While placing an element, drag with the right mouse button to pan |
| Zoom | Scroll to zoom around the pointer. Click the zoom percentage to return to 100% or choose **Fit view** to bring the elements back into view |
| Adjust the display | Toggle **Grid** and **Labels** at the top right of the canvas. Use the toolbar slider or number field to adjust **Ray density**, **Field lines** or **Field density** |

LightDraw starts in light mode. Click the moon or sun to switch themes. Your browser remembers your choice. Click the globe to switch between Simplified Chinese and English. Click the LightDraw logo or question mark for help.

### Position elements precisely

For line elements, X and Y locate the midpoint and **Angle** measures the direction from the first endpoint to the second. Spherical mirrors and curved gratings use the vertex instead. Adjust the **Radius** or **Focal length**, or expand **Curvature center** to enter its coordinates. For repeatable rotations, set **Step** and click the clockwise or counterclockwise button.

### Read the canvas

Coordinates and lengths use millimetres. Positive Y points down in optics and up in both field simulations. Arrows on field lines show field direction. In magnetostatics, `·` points towards you and `×` points away. Symbols inside the wire circles indicate current. Smaller dots and crosses across the canvas indicate the magnetic field.

## Save, open and export

- Set the **Scene name** under **Scene**. **Save scene** downloads the current scene as a `.lightdraw.json` file. Keep it to continue editing or share an editable experiment. Check that the download finishes in your browser.
- Optics scenes with glass, disk stops, transmission gratings or custom splitter ratios require version 15 and cannot be opened by older releases. Other optics scenes still save as version 14.
- **Open scene** loads a file into the matching canvas. Switch to the correct simulation first. LightDraw reads optics files from versions 1–15 and version 1 electrostatics and magnetostatics files. Files may be up to 16 MiB. Invalid or mismatched files leave the current scene intact. Opening a file successfully starts a fresh undo history.
- **Export PNG** downloads a picture of the canvas for use in a lesson. Set the zoom, grid and labels, then wait for **Ready**. The image has twice the canvas width and height and omits the selection handles. Save the scene separately to keep your edits.
- Each canvas remembers up to 100 edits. A drag counts as one edit. A new edit clears the redo history. You can undo clearing the canvas. Panning, zooming and changes to density leave the scene content unchanged.
- A dot next to a canvas name indicates unsaved edits. Before starting a blank scene, opening a file or loading an example, choose **Save**, **Discard** or **Cancel**. The unsaved marker disappears when you return to the last saved content. Your browser may warn you before leaving. Closing the page loses any unsaved edits and the undo history.

## Keyboard shortcuts

On macOS use `⌘` in place of `Ctrl`. In a text field, undo and redo apply to the text you are editing.

| Action | Shortcut |
| --- | --- |
| Open a scene | `Ctrl+O` |
| Save the active scene | `Ctrl+S` |
| Undo | `Ctrl+Z` |
| Redo | `Ctrl+Shift+Z` or `Ctrl+Y` |
| Select and move, Pan | `V`, `H` |
| Move the selection 1 mm | Arrow keys |
| Move the selection 10 mm | `Shift` + arrow keys |
| Remove the selection | `Delete` or `Backspace` |
| Cancel placement and return to selection mode | `Esc` |

The simulations are designed for classroom demonstrations. Sampling density and computation limits affect large scenes. See the [technical reference](technical.en.md) for methods, limits and file formats.
