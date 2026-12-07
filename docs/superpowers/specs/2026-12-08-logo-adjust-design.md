# Logo adjust step — design (short)

**Why.** Owners upload a logo, but it is always shown as a square filled edge to edge (`object-cover`), so
wide logos lose their sides, and files over 512 KB are refused. The owner asked to adjust the logo when
uploading it.

**Approaches.**
1. *Crop in the browser before upload (chosen).* The adjusted image is drawn at 512×512 and sent to the
   existing `PUT /t/{slug}/logo`. No server change; the card, dashboard and wallet keep reading one image.
2. *Store crop settings and apply them at display time.* Rejected: every consumer (card, dashboard,
   wallet passes) would have to apply the same crop.

**Decided with the owner.** Controls: zoom slider and drag (plus arrow keys) to position; "Fit whole
logo" (whole image inside the square, centred); background colour: white (default), black or the
card's main colour.

**Constraints.** Same accepted types (PNG, JPEG, WebP). Picked-file cap 10 MB (the 512 KB server cap
applies to the output). Output WebP, JPEG where the browser cannot encode WebP; quality is lowered if
the result is over 512 KB. fr/ar/en strings; RTL safe. A stored logo is not re-adjustable (pick the file
again).

**Left to the builder.** Frame size, slider range (contain … 4× cover), a faint circle guide for layouts
that show the logo as a circle.
