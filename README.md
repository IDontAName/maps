# War Map

A single-page war map for the campaign. You (the DM) place forces, edit city info and plan moves. Signed-in players can view it.

- **Site:** `index.html`, served by GitHub Pages from the repo root, like the Honor Tracker.
- **Sign-in:** the same accounts and passwords as the Honor Tracker (`rep-api-g2`, `g2_accounts`). Both sites run on the same GitHub Pages domain, so signing in to one signs you in to the other.
- **Backend:** Supabase project `dnd-action-tracker`, edge function `warmap-api`, tables `wm_maps`, `wm_sides`, `wm_cities`, `wm_troops`, `wm_log`, `wm_meta`, and the private storage bucket `wm-maps` for map images. Nothing here touches the Honor Tracker's tables except to check sign-in.
- `warmap-api/index.ts` is a reference copy of the deployed edge function. Editing it here does not redeploy it.
- `supabase/001_wm_tables.sql` is the table setup that has already been applied.

## First-time setup

1. Open **Maps** and use **Add image** on "Sovereign, Act 2" to upload the map image. The 54 city markers are already placed.
2. Check the scale. It's set so that a speed-3 dragon takes 7 days from Basgiath to the northern "Esben Mountains" label. Use **Set scale** to change it.
3. Use **Paint mountains** to mark mountain areas, then click **Save mountains**. Ground forces move 5x slower through painted areas.

## How the numbers work (all editable under Rules)

- **Combat power** is measured in infantry-equivalents. Standard/rare rider 250, extraordinary 1,000, golden 5,000, flier 50, Major 9,000, infantry 1.
- Signet riders are counted inside the rider total. Majors are counted inside the flier total.
- **Stormwardens:** 1.1x combat power if at least one is present.
- **Empress card bonus:** on/off, 3x ration production.
- Unknown values are left out of the total, and a "partial" warning shows.
- **Movement:** forces are one type only (dragon riders, gryphon fliers, or ground). Air time = scale days × 3 ÷ speed stat. Ground time = 5x the speed-3 air time on flat ground, and 5x more through painted mountains. The 5x ground speed is an estimate.

## Tools

- **Move / select:** drag forces. A line and the travel time show while you drag. Drop a force on a city to station it there, transfer part of it, or park it next to the city.
- **Transfer troops / Deploy a force / Split force** in the side panel move exact numbers between cities and forces. Everything is logged.
- **Hypothetical:** a private sandbox. Move, split and draw arrows freely. Nothing is saved to the real map unless you press **Apply moves to real map**. The plan is kept in your browser.
- **Player view** shows exactly what players see. Hidden cities, forces and info rows, and DM notes never reach players.
- **Forces:** combat power, troops and rations totalled for each side.
