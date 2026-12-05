# War Map

A single-page war map for the campaign. You (the DM) place forces, edit city info and plan moves. Signed-in players can view it.

- **Site:** `index.html`, served by GitHub Pages from the repo root, like the Honor Tracker.
- **Sign-in:** the same accounts and passwords as the Honor Tracker (`rep-api-g2`, `g2_accounts`). Both sites run on the same GitHub Pages domain, so signing in to one signs you in to the other.
- **Backend:** Supabase project `dnd-action-tracker`, edge function `warmap-api`, tables `wm_maps`, `wm_sides`, `wm_cities`, `wm_troops`, `wm_people`, `wm_log`, `wm_meta`, and the private storage bucket `wm-maps` for map images. Nothing here touches the Honor Tracker's tables except to check sign-in.
- `warmap-api/index.ts` is a reference copy of the deployed edge function. Editing it here does not redeploy it.
- `supabase/001_wm_tables.sql` is the first table setup. Later changes (rivers, calendar, people, march orders, player visibility) are already applied too.

## First-time setup

1. Open **Maps** and use **Add image** on "Sovereign, Act 2" to upload the map image. The 54 city markers are already placed.
2. Check the scale. It's set so that a speed-3 dragon takes 5 days from Basgiath to the northern "Esben Mountains" label. Use **Set scale** to change it.
3. Use **Paint terrain** to mark mountains and sea/impassable areas, and **Draw rivers** to trace rivers. Click **Save terrain** when done.

## How the numbers work (all editable under Rules)

- **Combat power** is measured in infantry-equivalents. Standard/rare rider 250, extraordinary 1,000, golden 5,000, flier 50, Major 9,000, infantry 1.
- Signet riders are counted inside the rider total. Majors are counted inside the flier total.
- **Key figures** with tags add to their city's or force's counts automatically. Extraordinary and Golden One both count (Braxen Thyr = 6,000), and Stormwarden turns on the 1.1x.
- **Stormwardens:** 1.1x combat power if at least one is present.
- **Empress card bonus:** on/off, 3x ration production.
- Unknown values are left out of the total, and a "partial" warning shows.
- **Movement:** forces are one type only (dragon riders, gryphon fliers, or ground). Air time = scale days × 3 ÷ speed stat. Ground time = 5x the speed-3 air time on flat ground, and 5x more through painted mountains. Each river crossing adds 1 day for ground forces. Sea is impassable to ground forces. The 5x ground speed is an estimate.
- **Rations (optional):** set "rations per soldier per day" under Rules to see how many days each city's storage lasts.

## Tools

- **Move / select:** drag forces. A line and the travel time show while you drag. Drop a force on a city to station it there, transfer part of it, or park it next to the city.
- **Transfer troops / Deploy a force / Split force** in the side panel move exact numbers between cities and forces. Everything is logged.
- **Hypothetical:** a private sandbox. Move, split and draw arrows freely. Nothing is saved to the real map unless you press **Apply moves to real map**. The plan is kept in your browser.
- **Player view** shows exactly what players see. Hidden cities, forces and info rows, and DM notes never reach players.
- **Forces:** combat power, troops and rations totalled for each side.

## Calendar, marches and undo

- The date starts at 22 September 610 AU. Use the arrows by the date (+1 day, +7) to advance time. Players see the date.
- **March orders:** drop a force on a city, or use **Transfer troops** in a city, and pick **March**. The force follows the fastest route (or an alternative that avoids rivers or mountains), shows as a pulsing dotted line with its arrival date, moves a step each day, and joins the city's garrison automatically on arrival. **Halt here** stops it.
- **Ctrl+Z** undoes the last change, including date changes.
- **Forces > On the march** lists every moving force. **Compare forces** puts two cities or forces side by side.
- Log lines carry the in-game date.

## Key figures

- Use **People** to add named figures with tags (Rider, Extraordinary, Golden One, Stormwarden, Flier, Major, and so on) and assign them to a city or force. A city's panel shows its key figures with transfer options; a figure can move instantly or travel as a party.
- Players see only the sides you allow under **Sides** (Navarre by default). Each side also has a player setting for forces: exact, very rough estimate, or hidden.
