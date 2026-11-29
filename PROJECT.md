# Project status

This repository is the active standalone nutrition Meal Planner, derived from `sudo-ant/Meal-planner` branch `codex/maia-nutrition` at commit `7f01b1e1e100bad82d24813b27fef7321c942694`. It is a provisional personal-use PWA with 55 recipes and 70 batch options. The approved nutrition data, yields, carbohydrate classifications, notes, and shopping rules are unchanged.

Plan selects recipes, approved batches, optional carbohydrates, and up to two cooking occasions where eligible. Shop aggregates selected ingredients and tracks Bought and At home. Cook shows the selected instructions and progress. Recipes browses the catalogue. Weight records local check-ins. Tracking is planned next, with preservation of existing data as a primary requirement; it is not implemented yet.

## Storage audit

`app.js` uses these four `localStorage` keys. Values are JSON. None has the same name as a legacy production key; production uses the same names *without* `.nutrition`.

| Key | Contents | Persistence |
| --- | --- | --- |
| `studentFoodPlanner.nutrition.currentWeek` | Version 3 plan: creation time, selected recipe and batch IDs, repeat and cooked counts, optional-carb and choice selections, Bought ingredient IDs. Version 2 weeks are read and normalised. | Cleared on New week. |
| `studentFoodPlanner.nutrition.atHome` | Version 1 list of At-home ingredient IDs. | Kept on New week. |
| `studentFoodPlanner.nutrition.hideBought` | Boolean Shop display preference. | Kept on New week. |
| `studentFoodPlanner.nutrition.weightEntries` | Array of Weight check-ins, with numeric weight and recorded date. | Kept on New week. |

GitHub Pages project paths under `sudo-ant.github.io` share one browser origin and therefore share `localStorage`. Keeping these exact keys means existing data at `/Meal-planner-nutrition-test/` is available automatically at `/Meal-planner-nutrition/` in the **same browser and profile**. The two nutrition sites also write the same keys: using both can overwrite or conflict with the other's state, especially after one version changes. Keep them on equivalent data formats during transition, then define a deliberate migration or cutover before Tracking changes storage. The legacy Meal Planner's four unprefixed keys do not collide by name.

There is no account, sync, backend, or automatic transfer across browsers, profiles, devices, or domains. Clearing site data can remove all local history. Preserve the current key names and value shapes, and plan an export/backup and migration strategy before adding Tracking or changing Weight storage.

## Data provenance

The signed-off, provisional nutrition proposal and manifest are in `build/`. The reviewed legacy source was `sudo-ant/Meal-planner` `data/recipes.json`, Git blob `bf1b9524b8346cd6650f0beb138bef59fdbe5b63`. Six approved recipes were omitted. `node scripts/validate-nutrition.mjs` checks counts, omissions, yields, carb classes, recipe guidance, references, fractional units, and Shop selection behaviour without reading the legacy repository.

Pulses and edamame alone do not trigger a C badge. Optional carbs can be omitted from the recipe and Shop; integrated carbs remain required. Real-world feedback is still needed on portions, satiety, practicality, and leftovers.
