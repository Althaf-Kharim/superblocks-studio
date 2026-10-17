# SuperBlocks Studio: redesign brief

SuperBlocks Studio is an offline Arduino and ESP32 learning studio for students (SuperTeacher), a Windows desktop app.
We are giving the existing, working app a new design while keeping its working logic.

## Folders
- `original/`: the existing source code. **Source of truth for all logic.** Read only: never edit, move or delete anything in it.
- `reference/superblocks-studio.html`: a browser preview of the new design. **Source of truth for look, layout and animation only.**
- `studio/`: a working COPY of `original/` (created when the plan is approved). All redesign and changes happen here, on the existing app. The new design is applied on top of the existing code, not rebuilt from scratch.

## What to take from reference/superblocks-studio.html
- Layout: slim top bar (menus, project name with saved dot, mode switcher Blocks / Python / MicroPython / Arduino, board chip, theme toggle, Compile, Upload), left icon rail with sliding drawers (Project, Devices, Examples, Libraries), large canvas, bottom panel (Serial monitor, Build console)
- Light and dark theme with the circular wipe transition, remembered between launches
- Design tokens: blue #1e90ff, green #0fb866, lime #86d11c, yellow #ffc400, red #ff3b4e, violet #7c5cff. Light paper #f1f5ff, ink #13204a. Dark paper #0c1122, sheet #151c36, ink #eef2ff
- Fonts: Plus Jakarta Sans (UI) and JetBrains Mono (code), bundled locally so it works offline
- Glossy gradients, brand-colour strip on the top bar, sliding mode pill, drawer/menu/panel animations, reduced-motion support
- Bright block colours per category, rounded (zelos) blocks
- The Bin: dragging a block onto it deletes the block and its stack
- The Circuit preview card: shows used pins by role, Run simulates pin writes, PWM, servo, waits and loops, and highlights the running block

## What to IGNORE in the reference (placeholders, use the real logic from original/)
- Compile, Upload and Detect board are simulated: use the real Arduino CLI code from `original/`
- Python and MicroPython tabs are placeholder text: use the real conversion from `original/`
- Library install toggles and the 5 hard-coded boards: use the real library/core management and board list from `original/`
- Saving through browser storage: use the real project save/open/backup from `original/`
- Block definitions and the Arduino generator in the preview are a simplified sample: compare with `original/` and keep whichever is more complete, never lose existing blocks
- Only 2 examples exist in the preview: keep all examples from `original/`

## Working rules
- Study before building. First step is a written summary, then a plan, and only after approval any code.
- Keep every existing feature working. Nothing the old app could do may disappear.
- Work in small steps, run the app to check each step, and commit to git after each one.
- Ask before installing packages or deleting anything.
- Explain things simply; the project owner is not a developer.

## Phases (after the study and plan are approved)
1. Study `original/`, summarise it, propose the plan
2. Copy `original/` to `studio/`, then apply the new shell, theme system and layout from the reference on top of the existing code, keeping everything wired to the existing logic
3. Restyle and improve each feature one at a time: blocks and code generation, boards, compile, upload, serial
4. Libraries and cores, projects and backups, Python and MicroPython, examples, Learning Mode
5. Circuit preview extras (sensors, if-conditions), installer, offline bundle, polish

## First prompt to paste
> Read SUPERBLOCKS_BRIEF.md and reference/superblocks-studio.html. The folder original/ holds the existing SuperBlocks Studio source. First study original/ and give me a short, simple summary: how it is structured, how compile, upload, serial, libraries and Python conversion work, and what we can reuse. Do not change or create anything yet. Then propose a plan to apply the new design to a copy of original/ in a new studio/ folder, keeping all existing features working.
