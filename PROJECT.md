# Project status

This repository is the active standalone nutrition Meal Planner, derived from `sudo-ant/Meal-planner` branch `codex/maia-nutrition` at commit `7f01b1e1e100bad82d24813b27fef7321c942694`. It is a provisional personal-use PWA with 55 recipes and 70 batch options. The approved nutrition data, yields, carbohydrate classifications, notes, and shopping rules are unchanged.

Plan selects recipes, approved batches, optional carbohydrates, and up to two cooking occasions where eligible. Shop aggregates selected ingredients and tracks Bought and At home. Cook shows the selected instructions and progress. Recipes browses the catalogue. Tracking records weight check-ins, history, changes, and week/month progress. Other metrics and sources may be added later.

## Storage audit

The app uses these `localStorage` keys. Values are JSON. None has the same name as a legacy production key; production uses the same names *without* `.nutrition`.

| Key | Contents | Persistence |
| --- | --- | --- |
| `studentFoodPlanner.nutrition.currentWeek` | Version 3 plan: creation time, selected recipe and batch IDs, repeat and cooked counts, optional-carb and choice selections, Bought ingredient IDs. Version 2 weeks are read and normalised. | Cleared on New week. |
| `studentFoodPlanner.nutrition.atHome` | Version 1 list of At-home ingredient IDs. | Kept on New week. |
| `studentFoodPlanner.nutrition.hideBought` | Boolean Shop display preference. | Kept on New week. |
| `studentFoodPlanner.nutrition.tracking` | Canonical Tracking dataset `{schemaVersion: 1, records: [...]}`. | Kept on New week. |
| `studentFoodPlanner.nutrition.weightEntries` | Legacy array of `{date, weight}` check-ins. Read once as a migration fallback; never changed or deleted by this app. | Kept untouched. |
| `studentFoodPlanner.nutrition.tracking.backup.vN` | Raw copy of a pre-migration Tracking dataset, created before a future schema upgrade from version N. | Kept for recovery. |

GitHub Pages project paths under `sudo-ant.github.io` share one browser origin and therefore share `localStorage`. Existing plan data and legacy Weight entries at `/Meal-planner-nutrition-test/` are therefore available at `/Meal-planner-nutrition/` in the **same browser and profile**. The test site is no longer active and must not be used once Tracking is live: it can still write the old Weight key but cannot see new Tracking records. The legacy Meal Planner's unprefixed keys do not collide by name.

Tracking version 1 records have stable `id`, `metric`, ISO `date`, numeric `value`, `unit`, and `source`. The UI currently writes only `metric: "weight"`, `unit: "kg"`, `source: "manual"`; migrated entries use `source: "legacy_weight"`. IDs for old entries are deterministic from their index and timestamp. If the canonical key is absent, valid old entries are copied into it once; the old key stays untouched. Once canonical Tracking exists, reloading never reimports deleted or edited old entries. Invalid old or canonical data is not overwritten. Writes fail closed if storage changes in another tab or cannot save.

Export downloads the entire Tracking dataset as JSON with `appId`, `schemaVersion`, and `exportedAt`. Import validates the complete file before writing, merges new IDs, skips identical IDs, and rejects conflicting IDs without changing saved data. Importing the same backup twice adds no duplicates. Before a future schema upgrade, make a raw backup under `studentFoodPlanner.nutrition.tracking.backup.vN`; never overwrite a different backup. A failed upgrade must leave the canonical value unchanged, and repeating a completed upgrade must be a no-op.

There is no account, sync, backend, or automatic transfer across browsers, profiles, devices, or domains. Clearing site data can remove local history. Keep exported JSON backups outside the browser. Future cloud or device imports need a deliberate source and identity strategy; none are implemented now.

## Data provenance

The signed-off, provisional nutrition proposal and manifest are in `build/`. The reviewed legacy source was `sudo-ant/Meal-planner` `data/recipes.json`, Git blob `bf1b9524b8346cd6650f0beb138bef59fdbe5b63`. Six approved recipes were omitted. `node scripts/validate-nutrition.mjs` checks counts, omissions, yields, carb classes, recipe guidance, references, fractional units, and Shop selection behaviour without reading the legacy repository.

Pulses and edamame alone do not trigger a C badge. Optional carbs can be omitted from the recipe and Shop; integrated carbs remain required. Real-world feedback is still needed on portions, satiety, practicality, and leftovers.
