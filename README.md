# Slug of Life — Survival of the Slimiest

A 1–4 player web game combining Conway's Game of Life with custom slug creation. Each player designs a slug using 7 randomly selected traits (mix of slug biology and anthropomorphic qualities), then competes in a cellular automaton survival simulation. Always 4 slugs total (humans + AI to fill).

## How to Play

1. **Choose Players** — Select 1–4 human players (AI fills remaining slots to 4 total).
2. **Create Slugs** — Assign values (1–10) to seven randomly chosen traits per human player (35 points total each).
3. **Begin Simulation** — Your slugs start in the four corners of a larger grid, represented as unique pixel-art sprites based on their attributes.
4. **Survive** — Populations grow, clash, and die based on Game of Life rules modified by traits.
5. **Win** — The slug that survives the longest wins.

## Traits

Traits are randomly selected each game from a pool including:

**Slug traits:** Sliminess, Slickness, Resilience, Speed, Adaptability, Moisture Retention, Regeneration, Toughness, Mucous Production, Camouflage  

**Anthropomorphic traits:** Charisma, Intelligence, Determination, Courage, Curiosity, Resourcefulness, Cunning, Empathy  

Higher values generally improve survival and reproduction in the simulation.

## Run Locally

Open `index.html` in a modern browser, or serve with a local server:

```bash
npx serve .
# or
python -m http.server 8080
```

Then visit `http://localhost:8080` (or the port shown).
