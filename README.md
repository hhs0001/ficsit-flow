# FicsitFlow — FOSS Satisfactory (1.0/1.1) Production & Manifold Planner

**Live Demo:** https://ficsit-flow.freecorps.workers.dev

**FicsitFlow** is a 100% client-side, MIT-licensed production planner and smart manifold diagrammer for **Satisfactory (1.0/1.1)**, built to solve the visual clutter and layout pain points of existing planners.

## Features

- **HiGHS LP Solver (WebAssembly):** Solves exact production chains, **Maximize Production** mode (given capped resource nodes), power plants (Coal, Fuel, Nuclear), cyclic fluid loops (Aluminum water recycling, Recycled Plastic/Rubber), Overclocking, and Somersloops.
- **Smart Hybrid Manifold Diagrams:**
  - **Capacity-Aware Row Chunking:** Automatically partitions machines into rows respecting your actual Belt Mk.1–6 and Pipe Mk.1–2 limits (e.g., 16× Coal Generators with Pipe Mk.1 + Belt Mk.2 → clean `6 + 6 + 4` rows, 1 dedicated pipe per row).
  - **Separated Solid vs. Fluid Channels & Spine Lanes:** Dedicated spaced input/output spines, visual bridges on crossings, layer toggles (*All / Solids / Fluids / Power*), smart Mk badges (shown only when Mk starts or changes), exact flow rates per segment, and hover path spotlighting.
  - **Interactive Construction Mode:** Click machines to check them off while building on a second monitor + Manifold Warm-up Time estimator.
- **Progression Profile & `.sav` Import:** Lock recipes/logistics to your current Phase (1–5), Tier (0–9), Belt/Pipe/Miner Mk, and Alternate Recipes — or drag-and-drop your `.sav` file to auto-detect everything.
- **Phase Priority Guide (Phases 1–5):** Space Elevator checklists, power milestones, high/medium/mall automation scale guidance, and S/A-tier Alternate Recipes with 1-click planning.
- **Factory Footprint, BOM & Blueprint Export (`.sbp` + `.sbpcfg`):**
  - Calculates real physical size in `8×8m` foundations, `4m` walls, single vs. multi-floor suggestions, transport estimates (Freight Cars / Drones), and complete Bill of Materials with **inventory slots**.
  - Auto-tiles blocks for **Blueprint Designer Mk.1 (`4×4`) / Mk.2 (`5×5`) / Mk.3 (`6×6`)** and exports binary `.sbp` + `.sbpcfg` ZIP files ready for Satisfactory.
- **Engineering Analyzers:** Fluid Pitfall Detector (Sloshing >95% & VIP Junction alerts), Resource Node Translator, Alternate Recipe "What-If" Simulator, Somersloop Impact Optimizer, and A/B Strategy Comparison.
- **Multi-Factory Workspace & Bilingual UI:** Connect multiple factories in a single save (exporting/importing surpluses), offline persistence, JSON project export/import, and native **PT-BR / EN** support parsed from Satisfactory's official `Docs.json`.

## Development

```bash
npm install
npm run dev
```

### Regenerating Game Data from Official `Docs.json`

```bash
# Uses local Steam install by default, or pass SATISFACTORY_DOCS_DIR=/path/to/Docs
npm run parse-docs
```

### Testing & Production Build

```bash
npm test
npm run build
```

## License & Attribution

MIT — see [LICENSE](./LICENSE).

- World resource node coordinates (`src/data/world-nodes.json`) derived from MIT-licensed community extractions ([Hirashi3630/satisfactory_node_heatmap](https://github.com/Hirashi3630/satisfactory_node_heatmap) & [rockfactory/satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics)).
- Satisfactory game data and map artwork are the property of Coffee Stain Studios, used for community planning reference.
