# aoki-smooth-corners

Android draws a rounded corner as a quarter circle: the edge turns at a constant rate from the first pixel of the corner, and the eye sees where the straight part ends. iOS and our web app ease into the turn. React Native has no `borderCurve` on Android, so this module gives every corner of the app that easing.

- `SmoothCorners` holds the curve and stands in for `Canvas.drawRoundRect` and `Path.addRoundRect`. Each half of a corner takes up to 1.53 radii of its side, as on iOS, and less where the side is too short. Circles stay circles.
- Clipping goes through `SmoothCorners.clipPath`. Android clips to a rounded rectangle in the shader, but draws any other path into a mask on the CPU, in every frame. So a clip is made of up to three rounded rectangles that have the smooth shape in common, to 0.4 percent of the radius. Skia also has to see the curve as convex, or it draws the shape itself on the CPU too.
- `aoki-smooth-corners-gradle-plugin` points the calls of React Native, Jetpack Compose's `RoundedCornerShape`, the words packages and our own modules at it while the app is compiled. No package is patched, so a call that an update renames goes back to quarter circles instead of failing. The build then stops with the name of the class it no longer finds the call in.

Android's shadows (`elevation`) and what clips images keep quarter circles: `Outline` takes nothing else for them.
