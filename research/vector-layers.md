# Research Report: Vector Layers and Vector Erasers in Clip Studio Paint and Related Apps

**Prepared for:** [TheSevenPens/devnotes#97](https://github.com/TheSevenPens/devnotes/issues/97) (background decisions in [#72](https://github.com/TheSevenPens/devnotes/issues/72))  
**Date:** 2026-12-13  
**Scope:** Research only (no app code written). Focuses primarily on **Clip Studio Paint (CSP)** as the reference for pen-drawn vector layers and vector erasers, compared against **Adobe Fresco**, **Krita**, **Affinity Designer**, **Adobe Illustrator**, **Inkscape**, **Paint Tool SAI Ver. 2**, **MediBang Paint**, and **Infinite Painter**.

> **Sourcing & epistemic markers:** Every factual claim about an app cites its source and labels its source type: **[Official docs]**, **[Official tips]**, **[Reverse-engineering]**, **[Community/Forum]**, or **[Tutorial]**. Underlying mechanisms that are not publicly documented by the vendor are explicitly marked ***Inferred***.

---

## Table of Contents
1. [The Vector Stroke Itself](#1-the-vector-stroke-itself)
2. [Vector Erasers](#2-vector-erasers)
3. [Editing Strokes After Drawing](#3-editing-strokes-after-drawing)
4. [Shape Tools on Vector Layers](#4-shape-tools-on-vector-layers)
5. [Interaction with the Rest of the App](#5-interaction-with-the-rest-of-the-app)
6. [File Formats and OpenRaster (`.ora`) Round-Trip Strategy](#6-file-formats-and-openraster-ora-round-trip-strategy)
7. [What Artists Actually Use (Workflows, Frustrations & Wish List)](#7-what-artists-actually-use-workflows-frustrations--wish-list)
8. [Spec-Ready Vector Eraser Behaviour & Proposed Stroke Data Model](#8-spec-ready-vector-eraser-behaviour--proposed-stroke-data-model)
9. [Open Questions & What Could Not Be Found Out](#9-open-questions--what-could-not-be-found-out)
10. [Sources Relied On Most](#10-sources-relied-on-most)

---

## 1. The Vector Stroke Itself

### 1.1 Clip Studio Paint (Reference Architecture)

#### What the artist sees and does
In Clip Studio Paint, a **Vector layer** looks and draws almost identically to a raster layer: the artist picks any pen, pencil, ink brush, textured brush, dual brush, or figure tool and draws naturally with a pressure-sensitive stylus ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)). Rather than baking pixels directly, CSP records each stroke as a mathematical **path** made of **control points** plus brush metadata, so the stroke can be scaled, transformed, reshaped, re-weighted, or given a different brush tip at any later time without quality loss ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).

However, **not every brush feature works on CSP vector layers**:
- **Color mixing / Paint & apply / Smudge / Blend tools are disabled** on vector layers because a vector stroke only stores path/point data rather than sampling and blending underlying layer pixels ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
- **Textured brushes, pencil brushes, and dual brushes DO work** on vector layers: CSP stamps the brush's tip images, grain/paper texture, scatter, and dual-brush combination along the stored mathematical centerline ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)). However, artists note that brushes relying on wet-mix/color-blending look slightly different (often flatter or lighter in density) on vector layers compared to raster layers because color mixing is turned off ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/)).
- **Vector Magnet** is a brush/pen setting active on vector layers that magnetically snaps the start or end point of a new stroke onto a nearby existing vector endpoint so lines meet cleanly without gaps ([Tutorial: Komaforge](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm) — see also `Connect lines` in CSP docs).

#### How it works underneath (observed from clean-room `.clip` reverse-engineering + *Inferred* details)
Clean-room reverse engineering of **719 real `.clip` files containing 1,171,055 vector objects and 11,096,846 control points** in `nanikasheila/csp-format` ([Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md), [`vector.rs`](https://github.com/nanikasheila/csp-format/blob/main/crates/csp-format/src/vector.rs)) reveals CSP's exact on-disk vector stroke representation:

- **No raster pixels are stored for vector layers on disk** — CSP re-renders vector strokes from `VectorObjectList.VectorData` when opening a `.clip` file ([Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)).
- **Per-stroke header** (88 bytes for standard freehand strokes; 92 bytes for polylines/frames; 96 bytes for speech balloons/tails):
  - `point_count` and object `flags` (bit `0x1000` marks a closed shape).
  - Precomputed integer **bounding box** `[x0, y0, x1, y1]` in layer coordinates (plus `LayerOffsetX/Y` for canvas position).
  - `main_color` (RGB), `sub_color` (RGB), and `opacity` (`f64`, `0.0–1.0`).
  - `brush_style` ID(s) pointing into the embedded `BrushStyle` table (which stores tip geometry/image, spacing, anti-aliasing level, and dynamics effectors with quadratic B-spline response curves `BrushEffectorGraphData`).
  - `brush_size` (`f64`, stored as **radius**, so full width at multiplier 1.0 is `2 × brush_size`).
- **Per-control-point record** (88 bytes for spline points; 104 bytes when secondary coordinates/handles are stored):
  - `x, y` (`f64`) in layer pixel coordinates.
  - Per-segment cached integer **bounding box** `[x0, y0, x1, y1]` (`i32 × 4`) for fast spatial culling and hit-testing.
  - Point `flags` (`u32`), where bit `0x2` marks a **sharp corner** (no smooth tangent).
  - **13 `f32` per-point dynamics values**, including:
    - slot 0 (`+36`): **pressure** (`0.0–1.0`);
    - slot 2 (`+44`): **velocity/speed** (`0.0–1.0`);
    - slot 11: a **per-point `u32` PRNG seed** so random rotation/jitter/scatter is **deterministic** across redraws and file reloads (preventing textured/jittery brushes from shimmering whenever you edit or reopen);
    - additional slots (*Inferred* by `csp-format` authors): per-point width multiplier and opacity ratio edited via the Control Point / Adjust Line Width tools.
- **Curve interpolation:** Freehand strokes (88-byte header) are evaluated as a **cubic spline passing through every control point**, with tangent `0.7 × (P[i+1] − P[i−1])` at smooth interior points, `0.55 × (neighbor − end)` at open endpoints, and zero tangent when the corner flag `0x2` is set ([Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)).
- **How width and pressure work:** At render time, each point's effective radius, opacity, and tip thickness are computed as `base × (min + (1 − min) × curve(pressure))` combined with velocity and random effectors ([Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)). *Inferred:* When the user edits a point's width directly with *Control point → Adjust line width* or *Adjust line width*, CSP modifies either the per-point width multiplier or the stored pressure-equivalent slot so the edit survives brush swaps.

#### Critical subtlety: Zoom rendering in CSP vs. pure vector apps
A frequent surprise for newcomers is that **zooming in past 100% on a CSP vector layer still shows document pixels** ([Community/Forum: CSP Ask & r/ClipStudio](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm); [Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)).
- CSP is fundamentally a pixel-canvas illustration engine: it rasterizes vector strokes at **document resolution (1:1)** (and downsamples via 2×2 mipmaps when zoomed out so thin lines don't vanish or shimmer) ([Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)).
- Strokes stay sharp when you **scale the stroke, transform the layer, or increase canvas resolution (`Change Image Resolution`)** because CSP re-stamps the brush at the new size.
- By contrast, **Adobe Illustrator**, **Inkscape**, **Affinity Designer** (Vector View Mode), and **Adobe Fresco** render vector paths at **viewport/screen resolution**, staying razor-sharp even at 800%–6400% zoom without changing document size.

**Recommendation for our web app:** *Inferred architecture:* Remember #72 states: *"the result is a vector stroke that is redrawn sharply at any zoom."* For crisp zoom-in beyond 100%, we should either (a) render vector layers directly to an offscreen viewport-resolution buffer when `view.zoom > 1` (while using a cached document-resolution tiled bitmap at `view.zoom <= 1` for speed and blend-mode/mask compositing), **or** (b) render at document resolution when composited with raster masks/filters and offer true viewport-crisp rendering when zoomed in. See [Open Question #1](#9-open-questions--what-could-not-be-found-out) because viewport-resolution rendering interacts subtly with raster-clipped layers, textured brushes, and `100%` pixel-exactness.

---

### 1.2 Comparison Across Related Apps

| App | Stroke representation | Per-point pressure / width | Textured brushes on vector layers? | Zoom rendering |
|---|---|---|---|---|
| **Clip Studio Paint** ([Official docs](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm), [csp-format](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)) | Centerline spline + control points + full `BrushStyle` recipe | Per-point pressure, velocity, width/opacity adjustments, per-point PRNG seed | **Yes** (tip stamps, grain, dual brush; color mixing disabled) | Document pixel grid (sharp on scale/resize, pixelated if zoomed >100%) |
| **Adobe Fresco** ([Official docs](https://helpx.adobe.com/il_he/fresco/desktop/draw-paint-animate-and-share/vector-brushes.html)) | True vector outline/stroke geometry (basic round, taper, flat, chisel, jitter) | Pressure & velocity modulate stroke outline width | **Limited** (smooth/outline vector brushes; textured/watercolor live brushes are raster-only) | Screen-crisp at any zoom |
| **Krita** ([Official docs: Vector layers](https://docs.krita.org/en/reference_manual/layers_and_masks/vector_layers.html), [Calligraphy](https://docs.krita.org/en/reference_manual/tools/calligraphy.html)) | Native **SVG** shapes. Normal brushes do **not** draw on vector layers; only Calligraphy, Path, Shape, and Text tools do | Calligraphy converts pressure/tilt into a **closed filled outline polygon**, not a centerline + per-point pressure stroke | **No** (flat SVG fills/strokes only) | Document rasterized with optional anti-aliasing toggle |
| **Affinity Designer** ([Official docs: Pressure](https://www.affinity.studio/help/curves-shapes-pressure/), [Stroke panel](https://www.affinity.studio/help/panels-stroke-panel/)) | Cubic Bézier centerline + a separate **stroke-level Pressure Profile curve** (sampled vs. node-count decoupled) | Pressure/velocity mapped onto a normalized `[0..1]` width curve editable in the Stroke panel or with the Stroke Width tool | **Yes** — "Image" and "Intensity" vector brushes stretch or tile a **raster texture along the vector path** (cannot be expanded into pure vector outlines via *Expand Stroke*) ([Official docs](https://www.affinity.studio/help/curves-shapes-expand-stroke/)) | Screen-crisp paths; raster-backed vector brush textures still depend on texture resolution |
| **Adobe Illustrator** ([Official docs: Variable-width strokes](https://helpx.adobe.com/illustrator/using/creating-variable-width-strokes.html), [Tools](https://helpx.adobe.com/illustrator/using/tools-reference.html)) | Two models: (1) Centerline Bézier path + variable-width profile (Calligraphic/Art/Bristle/Pattern brushes) or (2) **Blob Brush** (merges into closed filled outline shapes) | Pressure creates variable-width markers along centerline (or outline width on Blob Brush); asymmetric left/right widths via Width tool | Art/Scatter/Bristle brushes (vector-based shapes/stripes, not raster grain stamps) | Screen-crisp at any zoom |
| **Inkscape** ([Official docs: Calligraphy](https://inkscape-manuals.readthedocs.io/en/latest/calligraphy-tool.html)) | SVG paths; **Calligraphy tool** outputs closed filled shapes; **PowerStroke LPE** attaches variable-width control nodes to a centerline | Calligraphy maps tablet pressure & tilt into filled polygon width; PowerStroke uses explicit width nodes | **No** (pure SVG) | Screen-crisp at any zoom |
| **Paint Tool SAI Ver. 2** ([Community/Forum](https://www.reddit.com/r/PaintToolSAI/comments/1s3ypr8/sai2_line_work_layer_eraser/)) | "Linework" layer: centerline spline + control points | Explicit per-point pressure (`Pressure` tool adjusts % per point) | Simple pen/ink profiles (minimal texture compared to CSP) | Document pixel grid (sharp on scale/resize) |
| **MediBang Paint** ([Official tutorial](https://medibangpaint.com/en/tutorial/pc/layer/)) & **Infinite Painter** | Primarily raster layers (no CSP-style freehand pressure-vector layer with intersection erasing) | Raster-only brush strokes | N/A | Document pixel grid |

**Takeaway for our app:** **Copy CSP's centerline + per-point dynamics + brush-recipe model**, because it lets the exact same Stage 3B brush engine (Round, Pencil, Airbrush, textured tips, pressure/tilt/velocity curves) render vector strokes identically to raster strokes, while keeping strokes lightweight and editable via centerlines. Storing a **per-stroke or per-point PRNG seed** (as CSP does) is essential so textured/scattered strokes never shimmer when redrawn.

---

## 2. Vector Erasers

This is the core feature Seven highlighted. Clip Studio Paint's vector eraser is widely cited by comic and manga artists as the #1 reason they ink on vector layers ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/)).

### 2.1 The Four Things That Can Happen When You "Erase" on a CSP Vector Layer

Before detailing the three official Vector Eraser modes, there is a **critical trap** in Clip Studio Paint that catches almost every artist at least once:

#### Trap 0: Drawing with a Regular Brush Set to Transparent Colour (NOT a Vector Eraser!)
- **What CSP does:** On a raster layer, painting with the transparent colour (`C`) erases pixels. On a **vector layer**, painting with a brush set to transparent colour **does NOT delete or trim vector paths**—it creates a **brand-new invisible transparent vector stroke** with its own control points that masks pixels beneath it ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm), [CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
- **Why this is notorious:** Those invisible paths remain selectable, clutter `Show vector paths`, distort artwork when layers are moved or merged, and create phantom boundaries that break `Erase up to intersection` and `Fill up to vector path` ([Community/Forum: CSP Ask #118782](https://ask.clip-studio.com/en-us/detail?id=118782)).
- **What our app should do:** **Never create invisible transparent vector strokes when erasing on a vector layer.** When the active layer is a vector layer, switching to the Eraser tool—or toggling *Erasing* mode on a brush—should **always** perform real vector deletion/splitting (defaulting to *Erase touched areas* for ordinary erasing or the selected vector eraser mode), never leaving ghost paths behind.

---

### 2.2 The Three Vector Eraser Modes in Clip Studio Paint

Enabled via `Tool Property` / `Sub Tool Detail → Erase → Vector eraser` ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm), [CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)):

#### Mode A: Whole Line (`Erase whole line`)
- **Artist action:** Tap or swipe across any part of a vector stroke.
- **Result:** The **entire vector stroke object** is deleted immediately, regardless of intersections, length, or how little of it was touched ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm)).
- **Role of eraser size:** Determines only the hit-test radius (how wide a swath of strokes your swipe hits). A tiny eraser picks out one dense hair strand cleanly; a large eraser clears a whole cluster in one pass.
- **What remains:** Nothing from any touched stroke. Untouched strokes are completely unaltered.
- **Closed shapes:** Touching any part of a closed rectangle/ellipse/loop deletes the entire shape.

```text
MODE A: WHOLE LINE
Before:                     Eraser touches X:           After:
      |                           |
  ----+----                   ----+-X--                 (vertical untouched)
      |                           |                           |
  (horizontal & vertical      (touching horizontal            |
   are 2 separate strokes)     deletes ALL of it)             |
```

#### Mode B: Erase Up to Intersection (`Up to intersection`)
- **Artist action:** Swipe lightly across an unwanted tail, overhang, or middle segment between two crossings.
- **Result:** CSP finds the **mathematical centerline intersection(s)** along the touched stroke on either side of the touch point and deletes the entire contiguous sub-segment between the nearest bounding intersections (or from the touch point to an open endpoint if no intersection exists on that side) ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm), [CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
- **What counts as an intersection:**
  1. **Another stroke on the same vector layer** whose centerline mathematically crosses the touched stroke's centerline ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm)).
  2. **Self-intersection (the same stroke crossing itself, e.g., a loop or figure-8):** Yes — the self-crossing point acts as a valid intersection boundary; swiping the tail deletes only the tail up to the knot, and swiping inside the loop deletes the loop arc between its two crossings ([Official tips: CSP Tips #7586](https://tips.clip-studio.com/en-us/articles/7586)).
  3. **Strokes on other vector layers (`Refer all layers`):** When `Refer all layers` is checked (only visible in `Erase up to intersection` mode), CSP also treats vector centerlines on **all other visible vector layers** (and frame border / balloon vector paths) as stopping boundaries, while still only deleting strokes on the currently active vector layer ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm), [CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)). *Note:* CSP's Vector Eraser has `Refer all layers` (not a separate "Reference layer only" toggle—Reference layers are used by Fill/Selection tools; see [Open Question #2](#9-open-questions--what-could-not-be-found-out) on whether our app should offer *Current layer / Reference layers / All visible vector layers*).
  4. **Raster layers:** **Never** count as intersections for the vector eraser, even when `Refer all layers` is on ([Community/Forum: CSP Ask](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm)).
  5. **Nearly touching (visually overlapping, centerlines don't cross):** **Does NOT count as an intersection!** Because CSP tests mathematical centerlines rather than painted stroke edges, two thick strokes whose rendered ink touches—or even overlaps slightly—but whose centerlines stop 1 px short of crossing will **not** stop the eraser. Swiping one of them will erase right past the visual junction (or delete the entire stroke if it has no other crossings!) ([Community/Forum: CSP Ask #118264](https://ask.clip-studio.com/en-us/detail?id=118264)).
  6. **Overlapping endpoints / T-junctions:** If an endpoint lands *exactly* on another centerline (for example via *Vector Magnet* or *Snap to control points*), it acts as a boundary on the ending stroke; however, for the continuous bar of a T-junction, a stroke whose endpoint stops *just shy* of crossing the centerline will fail to split the bar due to floating-point/geometric gap. That is why CSP artists intentionally **overshoot** corners by a few pixels and trim the tails ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/)).
- **What happens to the remaining pieces:**
  - If an **end tail** is erased (1 bounding intersection + 1 open end): the stroke is **trimmed** at the intersection parameter `t*`, inserting a new endpoint at the intersection with interpolated pressure/width/dynamics; it remains **1 editable vector stroke**.
  - If a **middle span** between two intersections is erased: the original stroke is **split into 2 independent, fully editable vector strokes**, each preserving the original brush recipe, colour, opacity, and interpolated per-point pressure/width on its surviving half (*Inferred* from CSP behavior and `Control point → Split line` semantics; [Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
  - If a **closed shape** (e.g., an ellipse crossed by two lines) has one arc erased between two intersections: the closed flag (`FLAG_CLOSED`) is cleared and the remaining arc becomes an **open editable stroke** running between those two intersections (*Inferred* from `FLAG_CLOSED` in `csp-format` and standard curve splitting). If a closed shape has **0** intersections, touching it deletes the entire closed shape. If it has **1** single-point tangency/intersection, touching it deletes the entire loop up to that point (leaving nothing).
  - If a stroke has **zero intersections anywhere**: touching it in `Erase up to intersection` mode deletes the **entire stroke** (same result as *Whole line*)!
- **How eraser size matters:**
  - Eraser size does **not** determine how far along the stroke is erased (the intersections decide that).
  - Instead, eraser size determines **which stroke segments get hit** during a drag! A **too-large eraser** is a classic source of mistakes: if your eraser circle straddles an intersection, it touches *both* sides of the crossing (and potentially the crossing stroke itself!), wiping out both spans plus the crossing bar! Artists keep the intersection eraser small (typically 5–15 px) so it only touches the unwanted tail.

```text
MODE B: ERASE UP TO INTERSECTION — KEY CASES

Case B1: Overhanging tail (1 intersection)       Case B2: Middle bridge (2 intersections)
Before:          Swipe X:        After:          Before:          Swipe X:        After:
    |                |               |             |      |         |      |        |      |
----+----        ----+-X--       ----+             +------+         +--X---+        +      +
    |                |               |             |      |         |      |        |      |
                                 (1 trimmed                                         (split into 2
                                  stroke left)                                       editable strokes)

Case B3: Self-intersection (loop)                Case B4: Nearly touching (NO centerline cross!)
Before:          Swipe X:        After:          Before (thick ink):               After swipe X:
   ___              ___             ___          ██████████  (centerline: --------)
  /   \            /   \           /   \         ██████████   <-- 1px centerline gap!
  \   /            \   /           \   /         ██████████  (centerline: ===X====)  (ENTIRE lower
   \ /              \ /             \ /                                               stroke deleted!)
    X                X               *
   / \              / X             /            Case B5: Eraser too big (straddles crossing!)
                                (tail trimmed    Before:          Big O hits BOTH sides + vertical:
                                 at knot; loop        |                ( | )
                                 intact)          ----+----        ----( O )----   => BOTH halves of
                                                      |                ( | )          horizontal AND
                                                                                      vertical span gone!
```

#### Mode C: Erase Touched Areas (`Touched areas`)
- **Artist action:** Drag the eraser across a stroke just like a normal raster eraser.
- **Result:** Only the **portions of the vector centerline inside the eraser's swept capsule/circle** are removed ([Official docs: CSP Eraser tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm)).
- **What happens to remaining pieces:**
  - Erasing across the middle of a stroke **splits it into 2 (or more) independent editable vector strokes**, with new endpoints placed where the stroke enters and exits the eraser's swept boundary (*Inferred* from CSP split behavior).
  - Erasing an endpoint trims the stroke back cleanly.
  - Erasing a closed shape opens it into an open stroke (or multiple arcs if cut in two places).
- **How eraser size matters:** **Directly controls the width of the gap cut out of the stroke.**
- **Subtlety — Visual brush width vs. centerline hit:** *Inferred / observed in community reports:* If a stroke is very thick (say 40 px wide) and you graze its outer inked edge with a tiny 4 px vector eraser without touching its centerline, **nothing happens** (unlike a raster eraser which would shave a 4 px bite out of the thick ink). Conversely, once the eraser crosses the centerline, the **entire 40 px width disappears across that cut** (you cannot carve a half-width notch out of the side of a thick vector stroke—doing so requires either switching to a raster layer/layer mask or using a lower-opacity/narrower width edit).

```text
MODE C: ERASE TOUCHED AREAS
Before (1 stroke):            Eraser radius R sweeps across:     After (2 independent strokes):
A ======================== B  A ========(  R  )=========== B     A ========*       *=========== B
                                                                 (stroke 1)  (gap)  (stroke 2)

Edge case: Grazing outer ink of a 40px stroke without touching its centerline (-----):
  ██████████████████████
  ──────(centerline)────   <-- 4px eraser grazing top edge (o) does NOT shave ink!
  ██████████████████████
```

---

### 2.3 Subtle Edge Cases & Artist Surprises in CSP's Vector Eraser

1. **Thick-stroke blunt-cap "poking" / "whiskers" at intersections:** When a thick stroke (e.g., 20 px) crosses a thin stroke (e.g., 3 px) and you use *Erase up to intersection*, the thick stroke's centerline terminates exactly at the thin stroke's centerline—meaning **10 px of the thick stroke's round end-cap still protrudes 8.5 px past the thin stroke!** ([Official tips / Community: CSP Ask #118264](https://ask.clip-studio.com/en-us/detail?id=118264)). *Design opportunity:* A future option like *"Trim to stroke edge"* or a tapered/butt end-cap option could improve on CSP, though CSP's centerline stop is predictable and matches `Fill up to vector path`.
2. **Dense crossing clusters / tiny leftover "slivers":** If two lines cross almost tangentially (shallow angle) or intersect multiple times in a noisy hand-drawn wiggle, *Erase up to intersection* stops at the *first* microscopic crossing, leaving an unwanted tiny sliver that requires a second swipe.
3. **Zero-intersection deletion surprise:** Swiping a line that *looks* like it touches another stroke (visually) but misses by 0.5 px deletes the **entire line**—forcing an immediate `Ctrl+Z`.
4. **Invisible transparent-brush paths** (Trap 0 above): Accidentally using a pen in transparent mode leaves hidden centerlines that block `Erase up to intersection` in mid-air ([Community/Forum: CSP Ask #118782](https://ask.clip-studio.com/en-us/detail?id=118782)).
5. **Spline shape drift when splitting:** Because CSP freehand strokes use a smooth cubic spline whose tangents depend on neighboring control points (`0.7 × (P[i+1] − P[i−1])`), splitting a curved segment without subdividing (de Casteljau / Hermite re-parameterization) can slightly bend the remaining curve near the cut! *Inferred engineering rule for our app:* Always split curves using **exact mathematical subdivision** (e.g., de Casteljau for cubic Béziers, or inserting exact tangent-matched control points for splines) so the surviving stroke's silhouette does not jump by a single pixel when trimmed!
6. **Undo granularity:** One continuous pen-down → drag → pen-up sweep of the vector eraser is **one single Undo step** (even if it trimmed 12 overhanging hair lines in one swipe), so `Ctrl+Z` cleanly restores all of them at once (*Inferred* standard CSP behavior).

---

### 2.4 Vector Erasers in Related Apps (Comparison)

- **Paint Tool SAI Ver. 2:** Linework layer eraser has an **"Extends To:"** option with **3 exact counterparts to CSP**: `No` (touched area), `Intersections` (erase up to intersection), and `Entire Stroke` (whole line) ([Community/Forum: r/PaintToolSAI](https://www.reddit.com/r/PaintToolSAI/comments/1s3ypr8/sai2_line_work_layer_eraser/)). Very close to CSP, though limited to single-layer linework intersections.
- **Adobe Fresco:** Uses a clever gesture called **Vector Trim** ([Official docs: Adobe Fresco Vector Brushes](https://helpx.adobe.com/il_he/fresco/desktop/draw-paint-animate-and-share/vector-brushes.html)):
  - Hold the secondary **Touch Shortcut** + **1 swipe** over a segment → trims up to the nearest intersection (just like CSP's *Erase up to intersection*).
  - **3 swipes** over a stroke → deletes the **entire stroke** (like CSP's *Whole line*).
  - *Why it's noteworthy:* No tool switch is needed—you stay on your drawing brush and just swipe! (In our desktop/pen app, a dedicated Vector Eraser tool with the 3 modes + `E` hold-to-erase from #72 gives the same zero-friction workflow.)
- **Adobe Illustrator:**
  - **Eraser Tool (`Shift+E`)** cuts closed shapes into smaller closed shapes and splits open paths at the touched region (roughly *Erase touched areas*) ([Official docs: Illustrator Eraser](https://helpx.adobe.com/illustrator/using/eraser-tool.html)).
  - **Shape Builder (`Shift+M` + `Alt`)** deletes bounded regions and overhanging stroke tails between intersections—similar end result to CSP's *Erase up to intersection*, **but** requires pre-selecting all participating strokes first ([Official docs: Shape Builder](https://helpx.adobe.com/illustrator/using/shape-builder-tool.html)).
- **Affinity Designer:** Has no CSP-style intersection vector eraser; artists use the **Knife Tool** (slice curves) or **Shape Builder** (requires pre-selection) ([Official docs: Affinity Designer features](https://www.affinity.studio/help/introduction-key-features-vectordesign/)).
- **Inkscape:** Eraser (`Shift+E`) has 3 modes: **Delete objects touched** (like *Whole line*), **Cut out from shapes and paths** (boolean subtraction / like *Touched areas*), and **Clip from objects** (non-destructive clip mask)—**no** *Erase up to intersection* mode ([Tutorial: Logos By Nick](https://logosbynick.com/how-to-erase-in-inkscape/)).
- **Krita:** Has **no vector eraser** at all—the raster eraser does not work on vector layers; you must select shapes with the Shape Selection tool and press Delete or manually break nodes with the Shape Edit tool ([Official docs: Krita Vector layers](https://docs.krita.org/en/reference_manual/layers_and_masks/vector_layers.html), [Shape Edit](https://docs.krita.org/en/reference_manual/tools/shape_edit.html)).

**Recommendation for our app:** **Copy Clip Studio Paint's 3-mode Vector Eraser** (*Whole line*, *Erase up to intersection*, *Erase touched areas*) as the core eraser behavior whenever painting/erasing on a vector layer, **improve on CSP** by banning invisible transparent-brush ghost strokes, and offer **Scope: Current layer / Reference layers / All visible vector layers** for *Erase up to intersection*.

---

## 3. Editing Strokes After Drawing

### 3.1 Clip Studio Paint's Editing Suite

CSP splits post-draw vector editing into two complementary tool groups ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)):

1. **Operation → Object Tool (`O`) — Selection, Transform, & Style Editing:**
   - **Selecting strokes:** Tap a stroke directly, `Shift`-tap to multi-select, drag a marquee box (in Object tool settings), or create any raster selection (lasso/rect/wand) and run `Select → Select Overlapping Vectors` or `Select → Select Vectors Within Area` ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
   - **Transforming:** Bounding box move, scale, rotate, free transform, perspective, and flip—with an explicit **`Adjust line thickness when scaling`** checkbox (ON = proportional scaling; OFF = stroke stays exact same pixel width when you scale a character up/down, huge for consistent comic line weights!).
   - **Retroactive style edits:** With one or more strokes selected, changing **Main/Sub color**, **Brush size**, **Opacity**, or **Brush shape** (e.g., swapping a clean G-pen stroke into a rough textured pencil or dashed brush!) updates the selected strokes live ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
   - **Direct point editing:** Clicking a selected stroke also displays its control points so you can drag points right inside the Object tool without switching tools.

2. **Correct Line Tool Group (`Y`) — 7 Specialized Vector Sculpting Tools** ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm), [Sub Tool Detail `R`](https://help.clip-studio.com/en-us/manual_en/810_subtools/R.htm)):
   - **Control Point** (7 sub-modes):
     1. *Move control points* (with optional `Snap to control points` aligning horizontal/vertical/tangent to neighbors)
     2. *Add control point* (`+` cursor)
     3. *Delete control point* (`−` cursor)
     4. *Switch corner* (toggle smooth curve ↔ sharp corner flag `0x2`)
     5. *Adjust line width* (click a control point and drag left = thinner, drag right = thicker)
     6. *Adjust opacity* (click a control point and drag left = more transparent, right = more opaque!)
     7. *Split line* (tap any control point to split the stroke into two independent strokes)
   - **Pinch Vector Line:** Grab and push/pull a section of a stroke like a 1D liquify tool (`Fix end` [both / either / free], `Pinch level`, `Pen pressure`, `Effect range`, `Add control point`, `Connect lines`, `Snap to symmetry ruler`).
   - **Simplify Vector Line:** Paint over a dense, jittery hand-drawn stroke to reduce control points (`Simplify` strength, `Smooth corner`, `Process whole line`, `Convert curve` [Straight / Spline / Quadratic Bézier / Cubic Bézier], `Connect lines`, `Delete short lines`).
   - **Connect Vector Lines:** Paint across nearby open endpoints to weld them into a single continuous stroke (`Connect lines` gap distance, `Simplify`, `Connect lines with different properties`).
   - **Adjust Line Width:** Brush over strokes to change weight locally or globally (`Process whole line`):
     - *Thicken / Narrow* (adds/subtracts a fixed px delta — **note from official docs:** rounds off tapered tips; includes `At least 1 pixel` floor so lines don't vanish).
     - *Scale up width / Scale down width* (multiplies current width by a ratio — **preserves sharp tapered tips**!).
   - **Redraw Vector Line:** Draw over a clumsy section of an existing stroke to replace just that portion of its path (`Fix end`, `All layers`, `Connect lines`, `Simplify`, `Stabilization`).
   - **Redraw Vector Line Width:** Trace over an existing stroke with the stylus to re-record its line weight using live pen pressure without changing the path's shape!

### 3.2 Comparison with Related Apps

- **Adobe Illustrator:** Excels at precision width editing via the **Width Tool (`Shift+W`)**—drag anywhere along a path to insert a width handle, including **asymmetric** left/right widths (`Alt`-drag) ([Official docs](https://helpx.adobe.com/illustrator/using/creating-variable-width-strokes.html)). Lacks CSP's *Pinch* and *Redraw line width* brushes.
- **Affinity Designer:** Offers **Pencil Tool Sculpt Mode** (draw over the end or middle of a selected curve to smoothly re-route or extend it—very similar to CSP's *Redraw vector line*) and a **Stroke Width Tool** + Stroke panel pressure graph ([Official docs: Pressure](https://www.affinity.studio/help/curves-shapes-pressure/), [Vector features](https://www.affinity.studio/help/introduction-key-features-vectordesign/)).
- **Krita & Inkscape:** Traditional Bézier node editing (`Shape Edit Tool` in Krita; `Node Tool` + `PowerStroke` pink handles in Inkscape). Neither offers freehand *Pinch*, *Redraw vector line*, or *Adjust line width* brushes ([Official docs: Krita Shape Edit](https://docs.krita.org/en/reference_manual/tools/shape_edit.html)).

**Recommendation for our app (MVP priority order):**
1. **Must-have first wave:** Object select (tap + lasso/marquee) & Transform (with `Scale line thickness` toggle) + live change of **Colour / Brush / Size**; **Control Point** editing (move, add, delete, toggle corner, adjust width); **Simplify** (automatic gentle simplification on stroke completion + manual simplify).
2. **High-value second wave:** **Pinch vector line**, **Adjust line width** (Scale & Thicken/Narrow), **Connect lines**, and **Redraw vector line / width**.

---

## 4. Shape Tools on Vector Layers

### 4.1 Clip Studio Paint
On a CSP vector layer, **Figure / Direct Draw** tools produce the **exact same `VectorObject` type** as freehand brush strokes ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm); [Reverse-engineering: csp-format `05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)):
- **Tools:** Straight line, Curve (quadratic), Polyline, Continuous curve (configurable as **Straight line**, **Spline**, **Quadratic Bézier**, or **Cubic Bézier**), Rectangle, Ellipse, Polygon, and Lasso Fill (note: fill-only shapes cannot be created on a vector layer; shape tools draw outline strokes only—or if "Create fill" is selected, fill is disabled on vector layers).
- **Seamless mixing:** Because a Rectangle or Cubic Bézier curve is stored as a `VectorObject` with `FLAG_CLOSED` (for closed shapes) and a `BrushStyle` reference, **it mixes completely freely with hand-drawn pen strokes on the same vector layer**:
  - You can draw a hand-inked character arm passing in front of a Vector Rectangle doorframe on the same layer, and use **Vector Eraser → Erase up to intersection** to trim the doorframe right where the arm crosses it!
  - You can swap a Rectangle's outline to a rough textured Pencil brush, tweak its corner widths with *Adjust line width*, or pinch one edge with *Pinch vector line*.
- **Vector to Ruler (`Layer → Ruler/Frame → Ruler from vector`):** Converts any vector path (including imported SVGs) into a snap ruler so you can trace over it with natural pen pressure ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).

### 4.2 Comparison with Related Apps
- **Krita / Inkscape / Affinity Designer / Illustrator:** Shape tools produce filled + stroked vector objects (SVG primitives or parametric rectangles/ellipses) on the same vector layer, supporting vector fills, gradients, and boolean operations (Union, Subtract, Intersect). However, Krita cannot mix raster-style pressure brush strokes with those shapes at all ([Official docs: Krita Vector layers](https://docs.krita.org/en/reference_manual/layers_and_masks/vector_layers.html)).

**Recommendation for our app:** Follow **CSP's unified stroke model**: Line, Rectangle, Ellipse, Polyline, and Cubic Bézier shape tools on a vector layer emit standard `VectorStroke` objects (with `closed: true` for closed shapes and `corner: true` on sharp vertices) using the current brush & colour. That way, **Vector Eraser**, **Control Point editing**, **Adjust Line Width**, **Fill up to vector path**, and **Brush swapping** work identically on shapes and freehand strokes with zero special-case fragmentation.

---

## 5. Interaction with the Rest of the App

### 5.1 Clipping, Layer Masks, and Blend Modes
- **CSP:** Vector layers are first-class citizens in the layer stack—they support **opacity**, **all blend modes**, **layer masks** (raster masks that mask the rendered output of the vector layer), **clipping to a layer below**, and **having raster/adjustment layers clipped above them** (a super common comic technique: clip a raster layer above the vector line art layer to recolor specific ink lines without rasterizing the vectors!) ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
- **Unsupported pixel-mutating tools on CSP vector layers:** `Fill`, `Gradient`, `Blend`, `Liquify`, and pixel filters cannot directly mutate a vector layer ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm), [Liquify tool](https://help.clip-studio.com/en-us/manual_en/360_transform/Liquify_tool.htm)). Notably, **Mesh Transformation IS supported** on CSP vector layers (it warps control point positions through the mesh lattice) ([Official docs: CSP Mesh Transformation](http://www.clip-studio.com/site/gd_en/csp/userguide/csp_userguide/500_menu/500_menu_edit_transformation_mesh.htm)).

### 5.2 Filling & "Fill Up to Vector Path" (Centerline Filling)
This is CSP's second killer vector feature for comic flatting ([Official docs: CSP Advanced Fill](https://help.clip-studio.com/en-us/manual_en/420_fill/Advanced_Fill.htm), [Sub Tool Detail `R`](https://help.clip-studio.com/en-us/manual_en/810_subtools/R.htm)):
- **You do NOT fill directly onto the vector layer.** Instead, you mark the vector ink layer as a **Reference Layer** (or use `Refer multiple → All layers`), select a **raster color layer underneath**, and use the Fill Bucket / Enclose-and-Fill / Auto-Select tool.
- **`Fill up to vector path`:** Instead of stopping at the fuzzy anti-aliased outer pixel edge of a thick or textured brush stroke (which leaves ugly white halos), the fill engine **rasterizes the mathematical 1-px vector centerlines as the fill barrier**! The flat color automatically extends cleanly underneath the ink line right to its exact mathematical center, with **zero anti-aliasing halo** regardless of brush texture or line width!
- **`Include vector path`:** Sub-option when `Fill up to vector path` is ON—also includes the 1-px centerline pixels themselves in the fill so adjacent color regions meet seamlessly with zero 1-px gap if the ink layer is hidden or tinted ([Official docs: Sub Tool Detail `R`](https://help.clip-studio.com/en-us/manual_en/810_subtools/R.htm)).
- Combined with `Close gap` (already built in our Stage 3C!) and `Area scaling` (`To darkest pixel` / `Round` / `Rectangle`), comic artists flat entire pages in seconds.

```text
STANDARD PIXEL FILL vs. FILL UP TO VECTOR PATH

Standard raster fill (stops at AA edge):       Fill up to vector path (stops at centerline):
  ░░░░███│███░░░░  <-- ink stroke                ░░░░███│███░░░░  <-- ink stroke
  CCCC░░░│░░░BBBB      halo gaps (░)!            CCCCCCC│BBBBBBB      zero halo!
         ^                                              ^
     centerline                                     centerline (barrier)
```

### 5.3 Selections
- Standard raster selections (Rect, Ellipse, Lasso, Magic Wand) can **reference** a vector layer (and use *Fill up to vector path* on Wand).
- To select **vector objects** using a drawn selection area, CSP provides two commands:
  - `Select → Select Overlapping Vectors` (selects any stroke touching the selection mask)
  - `Select → Select Vectors Within Area` (selects only strokes completely enclosed by the selection mask) ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).

### 5.4 Converting Between Raster and Vector
- **Vector → Raster (`Layer → Rasterize`):** Straightforward one-way bake into a standard raster layer (lossy: loses vector editability, preserves exact visual appearance) ([Official docs: CSP Converting layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Converting_layers.htm)).
- **Raster → Vector (`Layer → Convert layer → Vector layer`):** Centerline/outline auto-tracing with configurable `Maximum line width` (blobs thicker than this value have only their outline traced rather than a centerline), `Correction` (simplification), `Export all in black`, `Include white`, `Anti-aliasing`, and `Density threshold` ([Official docs: CSP Converting layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Converting_layers.htm)). Artists note that auto-traced vectors have noisy control points and are much messier than lines drawn directly on a vector layer ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/)). *Recommendation:* Vector → Raster (`Rasterize`) is essential in MVP; Raster → Vector auto-tracing is optional / later.

### 5.5 Undo Granularity
- **Per-gesture atomic commands:** One pen stroke = 1 undo step; one vector eraser drag (even if it splits/deletes multiple strokes) = 1 undo step; one control-point drag or transform commit = 1 undo step; one property slider drag (e.g., changing brush size of selected strokes) = 1 undo step on pointer-up (*Inferred* from standard painting app undo models and our Stage 3A/3C history architecture).
- **Memory advantage:** Vector undo records store only the added/removed/modified stroke IDs and serialized stroke deltas—dramatically smaller than 256×256 raster tile snapshots!

### 5.6 Performance with Many Strokes (and How to Avoid CSP's Bottlenecks)
- **What artists report in CSP:** Dense comic/webtoon pages with thousands of cross-hatched vector strokes—especially drawn with textured/scatter/ribbon brushes—suffer severe **lag during transforms, pan/zoom redraws, and vector erasing** because CSP recalculates dense nodes and re-stamps brushes across large regions ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/), [CSP Support](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)).
- **Architectural mitigations for our web painting app (*Inferred*):**
  1. **Cached tiled raster backing per vector layer:** Each vector layer maintains a cached raster tile grid (reusing our Stage 3A 256×256 dirty-tile compositing pipeline!) so idle vector layers cost **0 ms** during painting on other layers or panning/zooming.
  2. **Per-stroke AND per-segment bounding boxes** (just like CSP's `VectorObject.bbox` and `Point.bbox` in `csp-format`!) + a lightweight spatial grid / BVH for O(log N) hit-testing and intersection lookup during Vector Eraser sweeps.
  3. **Dirty-rect incremental re-render:** When a stroke is added, edited, or erased, clear only the affected 256×256 tiles and re-draw only the strokes whose bounding boxes overlap those dirty tiles.
  4. **Gentle automatic point reduction on pen-up:** Raw 240 Hz pen events produce hundreds of redundant collinear points per stroke; fitting/simplifying slightly on pen-up (preserving pressure inflection points!) cuts point counts by 5–10× with zero visible change and makes both erasing and control-point editing vastly faster and cleaner.

---

## 6. File Formats and OpenRaster (`.ora`) Round-Trip Strategy

### 6.1 How Existing Apps Store and Export Vector Layers

| App | Native Storage | Export to SVG | Export to PSD | What Is Lost? |
|---|---|---|---|---|
| **Clip Studio Paint** | `.clip` (`CSFCHUNK` binary container + embedded SQLite database; `VectorObjectList.VectorData` big-endian external chunk + `BrushStyle` table) ([Reverse-engineering: csp-format](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md)) | **Yes** (`File → Export vectors` / `Copy vectors as SVG`) ([Official docs](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)) | **Rasterized** (CSP vector layers become flat raster layers in `.psd`) ([Community/Forum](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm)) | **SVG export loses:** pen pressure / variable line width, brush tip shape/texture, layer masks; Spline & Quadratic Béziers are converted to Cubic Béziers ([Official docs: CSP Vector layers](https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm), [CSP Save SVG](http://www.clip-studio.com/site/gd_en/csp/userguide/csp_userguide/500_menu/500_menu_save_svg.htm)). **PSD export loses:** all vector editability. |
| **Krita** | `.kra` (ZIP archive; vector layers stored natively as standard **`.svg`** files inside the archive) ([Official docs: Krita Vector layers](https://docs.krita.org/en/reference_manual/layers_and_masks/vector_layers.html)) | **Yes** (lossless for Krita's own SVG shapes) | Rasterized | Nothing lost for pure SVG; Krita does not store pressure-sensitive brush strokes in the first place. |
| **Affinity Designer** | Proprietary `.afdesign` binary | **Yes** (solid pressure strokes expanded to filled outlines; textured raster-backed vector brushes either rasterized or dropped) | Rasterized (or basic shape paths) | Textured vector brushes cannot become pure vector SVG paths ([Official docs: Expand Stroke](https://www.affinity.studio/help/curves-shapes-expand-stroke/)). |
| **Adobe Illustrator** | `.ai` (PDF-compatible + private Illustrator stream) | **Yes** (variable-width strokes expanded into filled outline paths) | Rasterized or shape layers | Variable-width centerline editability is lost in plain SVG (baked to outline polygons). |
| **Adobe Fresco** | Adobe Cloud Document (`.psdc` / Fresco vector format); sends directly to Illustrator as editable vector paths | Export via Illustrator / PDF / SVG | Rasterized or Illustrator handoff | Live raster brushes vs vector brushes remain separate. |

### 6.2 Packaging Vector Layers Inside OpenRaster (`.ora`) for Our App

Per the official OpenRaster 0.0.6 specification ([Official docs: OpenRaster Layer Stack Spec](https://www.openraster.org/baseline/layer-stack-spec.html), [File Layout Spec](https://www.openraster.org/baseline/file-layout-spec.html)):
- An `.ora` archive is a ZIP containing `mimetype` (`image/openraster`, stored uncompressed first), `stack.xml`, `mergedimage.png`, `Thumbnails/thumbnail.png`, and layer payloads in `data/`.
- OpenRaster's baseline `stack.xml` supports `<layer name="..." src="data/..." x="..." y="..." opacity="..." visibility="..." composite-op="..."/>` and allows **application-specific namespaced extensions** as long as baseline viewers can still render the file.
- Although `stack.xml` mentions `src="data/layer.svg"` as an example, **in practice most OpenRaster readers (GIMP, MyPaint, older viewers) only guarantee PNG `<layer src="data/*.png">` rendering**, AND plain SVG cannot natively store CSP-style per-point pressure/tilt/velocity + custom brush recipes without losing full editability!

**Recommended `.ora` packaging for our app (*Proposal*, aligned with #72):**
1. Keep `src="data/layer-N.png"` on `<layer>` pointing to the **rendered PNG fallback** so **Krita, GIMP, MyPaint, and any OpenRaster viewer open and display the vector layer with pixel-identical fidelity**!
2. Attach our own XML namespace (e.g., `xmlns:penapp="https://docs.sevenpens.com/ora-ext/v1"`) on `<image>` and add attributes on the `<layer>` element:
   ```xml
   <layer name="Inks"
          src="data/layer-3.png"
          x="0" y="0" opacity="1.0" visibility="visible" composite-op="svg:src-over"
          penapp:layer-type="vector"
          penapp:vector-src="data/layer-3.vector.json" />
   ```
3. Store the full lossless vector strokes (including embedded/referenced brush configs so reopening even after brush defaults change stays identical!) in `data/layer-3.vector.json` (canonical sorted JSON or compact binary+JSON so re-saving an unchanged document produces byte-identical data per #72).
4. Optional bonus: Also support **Export Vector Layer as SVG** (centerlines or expanded variable-width outlines) for interoperability with Illustrator/Inkscape/Krita, clearly documenting what is lost (brush textures/pressure dynamics) just like CSP does.

---

## 7. What Artists Actually Use (Workflows, Frustrations & Wish List)

Synthesized from CSP Tips, `r/ClipStudio` threads, CSP Ask Q&A, and comic inking tutorials ([Community/Forum: r/ClipStudio](https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/), [CSP Ask #118264](https://ask.clip-studio.com/en-us/detail?id=118264), [CSP Ask #118782](https://ask.clip-studio.com/en-us/detail?id=118782), [Official tips: CSP Tips #7586](https://tips.clip-studio.com/en-us/articles/7586)):

### 7.1 Top 5 Features Artists Rely On Most
1. **Overshoot-and-trim inking with `Vector Eraser → Erase up to intersection`:** Comic and manga inkers deliberately draw bold, confident, overshooting strokes (hair locks, intersecting clothing folds, perspective architecture, cross-hatching) and zip away the tails in a split second. It produces crisper energy than carefully trying to stop at a corner.
2. **Reference Layer + `Fill up to vector path` flatting:** Setting the vector ink layer as the Reference Layer and bucket-filling on a raster layer underneath eliminates anti-aliasing halos and drastically cuts flatting time.
3. **Post-inking weight tuning (`Adjust line width` & `Scale line thickness` toggle):** Thickening foreground silhouettes, thinning distant background lines, or scaling a character up 2× without fattening the ink weight.
4. **Reshaping without redrawing (`Pinch vector line`, `Control point`, `Redraw vector line`):** Fixing a slightly off jawline or curve in 2 seconds instead of redrawing the stroke 10 times.
5. **Swapping brush styles late:** Inking cleanly with a fast round G-pen, then testing how the whole page looks with a textured pencil or rougher ink nib via the Object tool.

### 7.2 Top 6 Artist Frustrations (Opportunities for Our App to Beat CSP!)
1. **Accidentally creating invisible transparent vector paths** when pressing `C` (transparent color) on a brush instead of switching to the Vector Eraser ([CSP Ask #118782](https://ask.clip-studio.com/en-us/detail?id=118782)). *(Our app can eliminate this bug completely by design!)*
2. **Centerline micro-gap surprises in `Erase up to intersection`:** Two thick strokes look connected visually, so swiping a tail unexpectedly deletes the whole stroke ([CSP Ask #118264](https://ask.clip-studio.com/en-us/detail?id=118264)). *(Optional visual hint on hover—highlighting the exact segment about to be deleted before pointer-down—would be a massive UX win!)*
3. **Thick-stroke blunt caps poking past thin crossing lines** at intersections.
4. **Performance lag on dense vector layers** (especially webtoons and heavy hatching with textured brushes).
5. **No vector fills / no Liquify on vector layers** (forcing artists to rasterize or maintain a separate raster layer below).
6. **Lossy SVG & PSD exports** (pressure and brush styling vanish on SVG export; vectors rasterize on PSD export).

---

## 8. Spec-Ready Vector Eraser Behaviour & Proposed Stroke Data Model

### 8.1 Precise Behavioural Specification for Vector Eraser Modes (*Proposal*)

Let a **vector layer** contain an ordered list of `VectorStroke` objects `S₁, S₂, …, Sₙ` (in draw order). Each stroke defines a continuous mathematical centerline curve `C(t)` for `t ∈ [0, 1]` (periodic with `C(0) = C(1)` when `closed === true`), evaluated as cubic Bézier / spline segments between control points.

Let the eraser gesture be a swept polyline `E` of circles of radius `R = eraserSize / 2` in document coordinates. A stroke segment `C([tₐ, t_b])` is **touched** by `E` if its minimum Euclidean distance to the centerline of `E` is `≤ R`.

> **Invariant 0 (No Ghost Strokes):** Erasing on a vector layer (whether via the Eraser tool or a brush in *Erasing* mode) **never** appends a transparent vector stroke. It always deletes or splits existing strokes on the active vector layer.
>
> **Invariant 1 (Atomic Undo):** One continuous eraser gesture (`pointerdown` → `pointermove*` → `pointerup`) records **one** undo transaction.
>
> **Invariant 2 (Shape & Dynamics Preservation):** Whenever a stroke is trimmed or split at parameter `t*`, exact curve subdivision (e.g., de Casteljau for cubic Béziers) inserts an exact endpoint at `C(t*)` with linearly/smoothly interpolated `pressure`, `tilt`, `velocity`, `widthScale`, and `opacityScale`. Surviving sub-strokes inherit the parent's `brushId`, `brushConfigSnapshot`, `color`, `opacity`, and deterministic PRNG seeds so their visual rendering does not jump or shimmer.

#### Mode 1: `whole-line` (Erase Whole Stroke)
- **Case 1.1 — Open stroke touched anywhere:** If any point of `C(t)` lies within distance `R` of `E`, remove the entire stroke from the active layer. *Remains:* nothing from this stroke.
- **Case 1.2 — Closed shape touched anywhere:** Same as 1.1; remove the entire closed shape. *Remains:* nothing.
- **Case 1.3 — Multiple strokes touched in one drag:** Every touched stroke on the active layer is removed in one undo step. *Remains:* only untouched strokes.

#### Mode 2: `up-to-intersection` (Erase Up to Nearest Intersection)
Let **Barrier Set `B`** be all vector strokes considered for intersections according to the `scope` setting:
- `scope = 'current'`: all strokes on the active vector layer (including the touched stroke itself for self-intersections!).
- `scope = 'reference'`: active vector layer + all visible vector layers marked as Reference layers.
- `scope = 'all'`: all visible vector layers in the document.
*(Raster layers are never in `B`.)*

For a touched stroke `S` (tested at its hit parameter(s) `t_hit` where `dist(C(t_hit), E) ≤ R`), compute the sorted set of all centerline intersection parameters `T = { t₁ < t₂ < … < t_k } ⊂ [0, 1]` where `S` crosses any stroke in `B` **or crosses itself** (`C(t_i) = C(t_j)` with `|t_i − t_j| > ε_self`, avoiding trivial adjacent-segment vertex coincidence):

- **Case 2.1 — Zero intersections (`k = 0`), open or closed stroke:** Delete the entire stroke `S`. *Remains:* nothing from `S`.
- **Case 2.2 — Open stroke, hit on an end tail (`t_hit < t₁` or `t_hit > t_k`):** Delete `[0, t₁]` (or `[t_k, 1]`). *Remains:* 1 trimmed open editable stroke covering `[t₁, 1]` (or `[0, t_k]`), with a new endpoint at `t₁` (or `t_k`).
- **Case 2.3 — Open stroke, hit on an interior span (`t_i < t_hit < t_{i+1}`):** Delete `(t_i, t_{i+1})`. *Remains:* **2 independent open editable strokes** covering `[0, t_i]` and `[t_{i+1}, 1]`.
- **Case 2.4 — Open stroke with self-intersection (loop/knot at `t_a < t_b` with `C(t_a) = C(t_b)`):** `t_a` and `t_b` are both in `T`.
  - Hit on tail `[0, t_a)` → trims tail; *remains:* `[t_a, 1]` (loop + other tail intact).
  - Hit on loop arc `(t_a, t_b)` → deletes loop arc; *remains:* 2 open strokes `[0, t_a]` and `[t_b, 1]` meeting at the former crossing.
- **Case 2.5 — Closed stroke (`closed = true`) with `k ≥ 2` intersections:** The intersections partition the cyclic curve into `k` arcs `(t₁, t₂), …, (t_k, t₁)`. Delete the touched arc `(t_i, t_{i+1})`. *Remains:* **1 open editable stroke** (`closed = false`) running continuously from `t_{i+1}` wrapping around `1 ≡ 0` to `t_i`. (If a single swipe touches 2 non-adjacent arcs of the closed stroke, 2 independent open arcs remain.)
- **Case 2.6 — Closed stroke with `k = 1` single-point intersection (tangent touch or single T-endpoint):** Deleting the single arc wrapping around `t₁` back to `t₁` removes the entire stroke. *Remains:* nothing.
- **Case 2.7 — Visually overlapping strokes whose centerlines do NOT cross (gap > `ε_snap`):** No intersection exists between them; treated as non-intersecting (falls through to Case 2.1 or next real crossing). *(Note: optionally, a small geometric endpoint tolerance `ε_snap ≈ 0.5 px` may treat an endpoint landing essentially on another centerline as a T-intersection, while keeping intentional visible gaps separate.)*
- **Case 2.8 — Single drag touches multiple spans or straddles an intersection:** Because the eraser drag tests every span touched by `E` (radius `R`), straddling an intersection touches both adjacent spans (and the crossing stroke if on the active layer) and deletes each touched span. *Important implementation nuance:* Evaluate intersections against the **snapshot of `B` at the start of the pointer stroke** (or apply sequentially per segment—see [Open Question #3](#9-open-questions--what-could-not-be-found-out)!), so crossing bar deletion doesn't cascade unpredictably mid-swipe.
- **Case 2.9 — Degenerate zero-length remnants:** Any surviving piece whose arc length is `< 0.5 px` (or `< 2` distinct points) is discarded rather than leaving invisible 0-px crumbs.

#### Mode 3: `touched-areas` (Erase Only Touched Portion)
For each stroke `S` on the active vector layer, find all maximal parameter intervals `[u_j, v_j] ⊂ [0, 1]` where `dist(C(t), E) ≤ R`:
- **Case 3.1 — Entire stroke inside `E` (`[0, 1]` covered):** Delete `S`. *Remains:* nothing.
- **Case 3.2 — One endpoint covered (`[0, v]` or `[u, 1]`):** Trim that end at `v` (or `u`). *Remains:* 1 shorter open editable stroke.
- **Case 3.3 — Interior interval `[u, v]` covered on an open stroke:** Remove `(u, v)`. *Remains:* **2 independent open editable strokes** `[0, u]` and `[v, 1]`. (Multiple disjoint intervals produce `m + 1` strokes.)
- **Case 3.4 — Single interval `[u, v]` covered on a closed stroke:** Remove `(u, v)` and set `closed = false`. *Remains:* **1 open editable stroke** from `v` wrapping around `1 ≡ 0` to `u`. (Two disjoint intervals produce 2 open arcs.)
- **Case 3.5 — Eraser grazes rendered outer ink without coming within `R` of the centerline:** *Remains:* stroke unchanged (centerline hit-test semantics, matching CSP).

---

### 8.2 Proposed Vector Stroke Data Model (*Proposal*)

Designed to align cleanly with our existing Stage 3B brush engine (`shared/brush/brush-engine-3b.js`) and Stage 4B OpenRaster (`.ora`) round-trip requirement from #72:

```js
// Proposal: VectorLayer & VectorStroke schema (JSON-serializable for .ora extension)
{
  schemaVersion: 1,
  layerId: "layer-3",
  strokes: [
    {
      id: "vs_0001",                  // Stable unique ID (for undo deltas, selection, and diffing)
      kind: "freehand",               // "freehand" | "line" | "polyline" | "rect" | "ellipse" | "bezier"
      curveType: "cubic-bezier",      // "linear" | "cubic-bezier" (universal, exact de Casteljau splitting + clean SVG export!)
      closed: false,                  // true for closed shapes (rect, ellipse, closed polygon/loop)

      // Style & Brush recipe (self-contained snapshot so file looks identical even if user edits presets later!)
      color: { r: 20, g: 26, b: 36 }, // Main sRGB 0..255
      opacity: 1.0,                   // Stroke-level opacity 0..1
      brushId: "round",               // Preset identifier ("round" | "pencil" | "airbrush" | ...)
      brushSize: 16.0,                // Base stroke diameter in doc px (matches Stage 3B cfg.size!)
      brushSnapshot: {                // Minimal frozen copy of dynamics/tip/texture/spacing/hardness/flow
        tip: "round",
        hardness: 0.9,
        spacing: 0.12,
        flow: 1.0,
        texture: "none",
        textureStrength: 0,
        textureScale: 1,
        angleMode: "fixed",
        angleDeg: 0,
        scatter: 0,
        taper: 0,
        minWidth: 0,
        dynamics: { /* size/opacity/flow/angle/scatter curve pairings */ }
      },
      seed: 184729103,                // Deterministic PRNG base seed so grain/scatter/jitter never shimmers!

      // Control points (cubic Bézier anchors with optional smooth/corner handles + per-point dynamics)
      points: [
        {
          x: 412.5, y: 280.25,        // Anchor position in document pixels (float64)
          inDx: 0, inDy: 0,           // Incoming handle offset relative to (x, y); (0,0) for endpoints/corners
          outDx: 14.2, outDy: -3.1,   // Outgoing handle offset relative to (x, y)
          corner: false,              // true = sharp corner (independent handles / linear break), false = smooth
          pressure: 0.62,             // Raw/curved pen pressure 0..1
          tiltX: 0.0, tiltY: 0.0,     // Or azimuth/altitude for tilt-aware pencil & chisel tips!
          twist: 0.0,                 // Barrel rotation (radians)
          velocity: 0.25,             // Normalized speed 0..1 (for velocity dynamics)
          widthScale: 1.0,            // Independent local width multiplier (for Adjust Line Width / Width tool!)
          opacityScale: 1.0           // Independent local opacity multiplier (for Control Point -> Opacity!)
        }
        // ...
      ],

      // Derived / runtime-only cache (NOT required on disk; recomputed on load & edit):
      // bbox: { x0, y0, x1, y1 }     // Full inked bounding box (curve bbox padded by max brush radius + scatter)
      // segBboxes: [ ... ]           // Per-segment tight bounding boxes for O(1) rejection during hit-test & intersection!
    }
  ]
}
```

#### Why each field is needed
- **`curveType: "cubic-bezier"` as the canonical internal representation** (with `"linear"` for straight polylines): Every shape tool (Line, Rect, Ellipse, Polyline, Bézier) and every pen-drawn freehand stroke (fitted via Schneider's cubic Bézier curve-fitting algorithm with pressure-inflection preservation) maps cleanly into cubic Béziers. Cubic Béziers have **exact mathematical subdivision (de Casteljau)**—so vector eraser trimming/splitting never shifts the surviving curve by even 0.01 px—and export cleanly to SVG!
- **`points[i]` storing both `pressure` and `widthScale` / `opacityScale`:** Keeps original pen dynamics intact while allowing local edits (like CSP's *Adjust line width* or *Control point → Adjust opacity*) without clobbering raw pressure.
- **`tiltX/tiltY` (or `azimuth/altitude`), `twist`, `velocity`:** Matches our existing Stage 3B brush engine's inputs so Pencil tilt-shading and velocity/direction-following tips render identically on vector and raster layers.
- **`brushSnapshot` + `seed`:** Guarantees the #72 hard requirement (*"Save, reopen, and the strokes are still editable vectors, identical to before"*) even if the user later changes a brush preset or edits a textured/scattered stroke.
- **`bbox` & `segBboxes` (runtime cache):** Directly inspired by CSP's `.clip` format (`VectorObject.bbox` + `Point.bbox`); prevents dense-layer lag during erasing, selection, and dirty-tile redraws.

---

## 9. Open Questions & What Could Not Be Found Out

### Open Questions for Seven to Decide
1. **Zooming past 100% — document-pixel grid (CSP style) vs. screen-crisp re-rasterization (Illustrator/Fresco style)?**
   - CSP rasterizes vector layers onto the document pixel grid, so zooming to 400% shows document pixels (strokes only sharpen when you scale the stroke or resize the canvas). #72 says *"the result is a vector stroke that is redrawn sharply at any zoom."* Rendering vector layers at viewport resolution when `zoom > 1` gives crisp Illustrator-style zoom, **but** creates a subtle tradeoff when a vector layer has a raster layer mask, raster clipping parent, or blend mode with raster layers below (which live at document resolution). Should we:
     - **(A)** Render vector layers crisp at screen resolution when zoomed in (re-rasterizing visible strokes to the viewport buffer, compositing document-res masks smoothly), **or**
     - **(B)** Render at document resolution like CSP (instant compositing, exact WYSIWYG export, sharp on layer/object/canvas scale)?
2. **Intersection scope options for `Erase up to intersection`:**
   - CSP offers a binary toggle: *Current layer* vs. *Refer all layers*. Should our app offer a 3-way scope matching our Fill Bucket: **Current layer / Reference layers / All visible vector layers**?
3. **Sequential vs. snapshot evaluation during a multi-stroke `Erase up to intersection` swipe:**
   - If you drag the intersection eraser quickly across *both* arms of a `+` intersection in one swipe, should intersections be computed against the pre-swipe snapshot (so trimming arm 1 doesn't cause arm 2 to lose its crossing and vanish entirely), or sequentially? *(Snapshot-per-gesture is much safer and less surprising—worth confirming!)*
4. **Hover preview highlight for Vector Eraser:**
   - CSP gives no preview before you swipe, which is why micro-gap whole-line deletions surprise artists. Should our vector eraser show a subtle translucent highlight of the exact stroke segment that will be erased as the pen hovers (or keep zero hover clutter like CSP)?
5. **Initial editing tool scope for the first vector stage:**
   - CSP has 7 separate *Correct Line* sub-tools plus *Object* tool. For our first vector stage, is the right MVP: **Object select/transform/restyle + Control Point edit (move/add/delete/corner/width) + Simplify**, deferring *Pinch*, *Redraw*, and *Connect* to a follow-up stage?
6. **Raster → Vector auto-tracing (`Convert layer`):**
   - Vector → Raster (`Rasterize`) is straightforward and clearly needed. Should Raster → Vector auto-tracing be deferred to a later stage?

### What Could Not Be Found Out
- **Exact internal intersection algorithm & tolerance in CSP:** Celsys does not publish CSP's source code. Whether CSP solves curve-curve intersections analytically (Bézier clipping / fat-line subdivision) or by flattening splines into dense micro-polylines before segment intersection—and the exact floating-point endpoint snap tolerance (if any)—could not be confirmed from public docs or `csp-format` (which documents the `.clip` file format, not the runtime eraser algorithm).
- **Remaining undecoded `.clip` per-point `f32` fields:** In `nanikasheila/csp-format`, out of the 13 per-point `f32` values in `VectorData`, slot 0 (pressure), slot 2 (velocity), slot 10 (distance), and slot 11 (PRNG seed) are confirmed; the exact mapping of the remaining slots (inferred to hold width/opacity ratios, tilt, etc.) and the extra 16 bytes in 104-byte points (and rare 120-byte points) are still marked partially undecoded in `docs/spec/05-vector.md`.
- **Adobe Fresco's exact internal vector brush format:** Adobe's online help page (`helpx.adobe.com/fresco/using/vector-brushes.html`) returned HTTP 403 to direct automated fetch (details were confirmed via search snippets of the official Adobe Help page), and Adobe does not publish the binary schema of Fresco's cloud vector brush stroke format.
- **Direct live testing of CSP:** Clip Studio Paint was not installed in this workspace, so no *observed* live tests inside CSP could be run; all CSP claims are backed by official Celsys documentation, `csp-format` corpus evidence, and verified community threads.

---

## 10. Sources Relied On Most

1. **[Official docs] Clip Studio Paint User Guide — Vector layers:** <https://help.clip-studio.com/en-us/manual_en/180_layers/Vector_layers.htm>
2. **[Official docs] Clip Studio Paint User Guide — Eraser tools:** <https://help.clip-studio.com/en-us/manual_en/240_brushes/Eraser_tools.htm>
3. **[Official docs] Clip Studio Paint User Guide — Sub Tool Detail (`R`: Redraw, Reference, Fill up to vector path / Include vector path):** <https://help.clip-studio.com/en-us/manual_en/810_subtools/R.htm>
4. **[Official docs] Clip Studio Paint User Guide — Advanced Fill:** <https://help.clip-studio.com/en-us/manual_en/420_fill/Advanced_Fill.htm>
5. **[Official docs] Clip Studio Paint User Guide — Converting layers:** <https://help.clip-studio.com/en-us/manual_en/180_layers/Converting_layers.htm>
6. **[Official docs] Clip Studio Paint User Guide — Liquify tool:** <https://help.clip-studio.com/en-us/manual_en/360_transform/Liquify_tool.htm>
7. **[Official docs] Clip Studio Paint User Guide — SVG Export & Import / Mesh Transformation:** <http://www.clip-studio.com/site/gd_en/csp/userguide/csp_userguide/500_menu/500_menu_save_svg.htm>, <http://www.clip-studio.com/site/gd_en/csp/userguide/csp_userguide/500_menu/500_menu_file_read_svg.htm>, <http://www.clip-studio.com/site/gd_en/csp/userguide/csp_userguide/500_menu/500_menu_edit_transformation_mesh.htm>
8. **[Reverse-engineering] `nanikasheila/csp-format` (`.clip` format spec verified on 719 real CSP files / 1.17M vector objects):** <https://github.com/nanikasheila/csp-format/blob/main/README.en.md>, [`docs/spec/05-vector.md`](https://github.com/nanikasheila/csp-format/blob/main/docs/spec/05-vector.md), [`crates/csp-format/src/vector.rs`](https://github.com/nanikasheila/csp-format/blob/main/crates/csp-format/src/vector.rs)
9. **[Official docs] OpenRaster Specification 0.0.6:** <https://www.openraster.org/baseline/layer-stack-spec.html>, <https://www.openraster.org/baseline/file-layout-spec.html>
10. **[Official docs] Krita Manual 5.3 — Vector Layers, Calligraphy Tool, Shape Edit Tool:** <https://docs.krita.org/en/reference_manual/layers_and_masks/vector_layers.html>, <https://docs.krita.org/en/reference_manual/tools/calligraphy.html>, <https://docs.krita.org/en/reference_manual/tools/shape_edit.html>
11. **[Official docs] Adobe Help — Fresco Vector Brushes & Illustrator (Variable-Width Strokes, Eraser, Shape Builder):** <https://helpx.adobe.com/il_he/fresco/desktop/draw-paint-animate-and-share/vector-brushes.html>, <https://helpx.adobe.com/illustrator/using/creating-variable-width-strokes.html>, <https://helpx.adobe.com/illustrator/using/eraser-tool.html>, <https://helpx.adobe.com/illustrator/using/shape-builder-tool.html>
12. **[Official docs] Affinity Designer Help — Pressure, Stroke Panel, Expand Stroke, Vector Features:** <https://www.affinity.studio/help/curves-shapes-pressure/>, <https://www.affinity.studio/help/panels-stroke-panel/>, <https://www.affinity.studio/help/curves-shapes-expand-stroke/>, <https://www.affinity.studio/help/introduction-key-features-vectordesign/>
13. **[Official docs & Tutorial] Inkscape Manual (Calligraphy) & Eraser Modes:** <https://inkscape-manuals.readthedocs.io/en/latest/calligraphy-tool.html>, <https://logosbynick.com/how-to-erase-in-inkscape/>
14. **[Official tutorial] MediBang Paint Layers:** <https://medibangpaint.com/en/tutorial/pc/layer/>
15. **[Official tips & Community/Forum] CSP Tips #7586, CSP Ask #118264 & #118782, `r/ClipStudio`, `r/PaintToolSAI`:** <https://tips.clip-studio.com/en-us/articles/7586>, <https://ask.clip-studio.com/en-us/detail?id=118264>, <https://ask.clip-studio.com/en-us/detail?id=118782>, <https://www.reddit.com/r/ClipStudio/comments/yfp03b/any_tips_for_making_good_lineart_using_vector/>, <https://www.reddit.com/r/PaintToolSAI/comments/1s3ypr8/sai2_line_work_layer_eraser/>
