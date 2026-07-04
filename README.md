# Wall Templates

[English](README.md) | [Русский](README.ru.md)

A [Foundry VTT](https://foundryvtt.com/) module: wall generation from geometric shapes, improved drawing modes and automatic merging of collinear walls.

## Features

### Template palette

- Shapes: circle, ellipse, square, rectangle, polygon (3–12 sides), ray of a set width.
- Click an edge on the preview to skip its wall. Press and sweep to toggle several edges at once.
- Circles and ellipses can have a gap in degrees, handy for arenas with an entrance.
- Rotate with a degree field, a 90° button, a mirror, or by holding the right button on the preview.
- The wall type follows the active tool of the stock panel: normal, terrain, invisible, ethereal, door, secret, window.

### Drawing on the scene

- While the palette is open, dragging on the canvas draws the selected shape. Closing the palette returns regular drawing.
- Holding the right button mid-drag freezes the size and rotates the shape. The final angle is remembered.
- Template snapping shifts the whole shape to the nearest wall without distortion.
- Regular drawing can snap to the closest point of an existing wall, not just its endpoints.
- The "draw over walls" mode starts a new wall when you click an existing one instead of selecting it.

### Collinear wall merging

- After any wall is created, collinear walls on the same line are merged, and duplicates disappear.
- Overlaps are resolved by wall type priority, so a door cuts an opening in a wall.
- Priorities are editable. Contested overlaps of equal priority are resolved with a dialog.
- A "merge the whole map" button lives in the settings window.

### Wall tool settings window

Gathers the module toggles, the stock grid vertex snapping and the toggles of neighboring modules (Monk's Wall Enhancement, Quick Doors) in one place, hiding their duplicate buttons from the panel.

## Compatibility

- Foundry VTT v13.
- Optional integrations: Monk's Wall Enhancement, Quick Doors.

## Installation

1. **Add-on Modules → Install Module**.
2. Paste into the **Manifest URL** field:
   ```
   https://github.com/def-gu/wall-templates/releases/latest/download/module.json
   ```
3. Install and enable the module in your world settings.

## Development

The pure geometry and the merge engine are covered by node tests:

```
node --test test/geometry.test.mjs test/merge.test.mjs
```

## License

[MIT](LICENSE)
