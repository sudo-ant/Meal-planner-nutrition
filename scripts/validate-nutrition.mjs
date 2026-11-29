import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "..");
const readJson = path => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const recipes = readJson("data/recipes.json");
const ingredients = readJson("data/ingredients.json");
const proposal = readJson("build/recipes_nutrition_final_proposal_changes_2026-11-28.json");
const manifest = readJson("build/Maia_nutrition_build_manifest_2026-11-28.json");
const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
const ingredientIds = new Set(ingredients.map(ingredient => ingredient.id));
const omitted = new Set(proposal.meta.omitted_recipes);
const removedBeforeUse = new Set(["bean_veg_one_pot", "sopa_de_lentejas", "lentil_bolognese", "french_style_green_lentil_stew"]);
const classifications = proposal.meta.carb_classification;
const carbIds = new Set(["rice", "dry_pasta", "dry_noodles", "rice_noodles", "potatoes", "tortilla_wraps", "rice_paper_wrappers", "risotto_rice"]);

assert.equal(recipes.length, 51);
assert.equal(manifest.nutrition_recipe_count, 55);
assert.equal(new Set(byId.keys()).size, recipes.length);
assert.equal(recipes.reduce((count, recipe) => count + recipe.batchOptions.length, 0), 64);
assert.equal(manifest.nutrition_batch_count, 70);
assert.equal(omitted.size, manifest.omitted_recipe_count);
for (const id of omitted) assert.ok(!byId.has(id), `${id}: omitted recipe present`);
for (const id of removedBeforeUse) assert.ok(!byId.has(id), `${id}: removed recipe present`);
assert.ok(!recipes.some(recipe => recipe.group === "Vegetarian / Eggs"));
assert.ok(!readFileSync(resolve(root, "index.html"), "utf8").includes("Vegetarian / Eggs"));
for (const [arrangement, ids] of [["integrated", classifications.integrated_recipe_ids], ["optional", classifications.optional_recipe_ids]]) {
  assert.equal(ids.length, manifest.carb_classification[arrangement]);
  assert.deepEqual(new Set(recipes.filter(recipe => recipe.nutrition.carbArrangement === arrangement).map(recipe => recipe.id)),
    new Set(ids.filter(id => !removedBeforeUse.has(id))));
}
assert.equal(recipes.filter(recipe => !recipe.nutrition.carbMarker).length, manifest.carb_classification.none_or_minor - 2);

for (const recipe of recipes) {
  assert.equal(recipe.nutrition.carbMarker, ["optional", "integrated"].includes(recipe.nutrition.carbArrangement), recipe.id);
  assert.equal(recipe.nutrition.edamameTriggersCarbMarker, false, recipe.id);
  assert.ok(recipe.steps.length && recipe.steps.every(step => typeof step === "string" && step.trim()), recipe.id);
  const guidance = {
    optional: "Carbohydrate is optional. Include the reduced portion if wanted.",
    integrated: "Carbohydrate is included as part of this recipe."
  }[recipe.nutrition.carbArrangement];
  if (guidance) assert.ok(recipe.notes.includes(guidance), `${recipe.id}: nutrition guidance`);
  else assert.ok(recipe.notes.every(note => !/No C marker|nutrition.guided/i.test(note)), `${recipe.id}: internal nutrition note`);
  const visibleText = JSON.stringify({ title: recipe.title, steps: recipe.steps, notes: recipe.notes,
    batches: recipe.batchOptions.map(batch => ({ label: batch.label, notes: batch.notes, ingredients: batch.ingredients,
      choices: batch.choices })) });
  assert.ok(!/\bMaia\b|No C marker|nutrition.guided/i.test(visibleText), `${recipe.id}: internal or personal wording`);
  assert.ok(!/(?:^|\s)[¼½¾] mugs\b/i.test(visibleText), `${recipe.id}: fractional mug grammar`);
  for (const batch of recipe.batchOptions) {
    assert.ok(batch.yield.min > 0 && batch.yield.max >= batch.yield.min, `${recipe.id}/${batch.id} yield`);
    assert.equal(batch.nutrition.carbArrangement, recipe.nutrition.carbArrangement, `${recipe.id}/${batch.id} classification`);
    for (const ref of [...batch.ingredients, ...batch.choices.flatMap(choice => choice.options.flatMap(option => option.ingredients))]) {
      assert.ok(ingredientIds.has(ref.ingredientId), `${recipe.id}/${batch.id}: ${ref.ingredientId}`);
      assert.ok(["required", "optional"].includes(ref.status), `${recipe.id}/${batch.id}: ${ref.ingredientId} status`);
    }
    if (recipe.nutrition.carbArrangement === "optional") {
      assert.ok(batch.ingredients.some(ref => carbIds.has(ref.ingredientId)) || batch.choices.some(choice => choice.options.some(option => option.ingredients.some(ref => carbIds.has(ref.ingredientId)))), `${recipe.id}/${batch.id} lacks optional carb`);
      for (const ref of batch.ingredients.filter(ref => carbIds.has(ref.ingredientId))) assert.equal(ref.status, "optional", `${recipe.id}/${batch.id} direct carb`);
      for (const choice of batch.choices.filter(choice => choice.options.some(option => option.ingredients.some(ref => carbIds.has(ref.ingredientId))))) {
        assert.equal(choice.required, false, `${recipe.id}/${batch.id} carb choice required`);
        assert.equal(choice.defaultOptionId, undefined, `${recipe.id}/${batch.id} carb choice default`);
      }
    }
  }
}

for (const row of proposal.batchChanges.filter(row => row["Final yield"] !== "OMIT" && !removedBeforeUse.has(row["Recipe ID"]))) {
  const batch = byId.get(row["Recipe ID"])?.batchOptions.find(item => item.label === row.Batch);
  assert.ok(batch, `${row["Recipe ID"]}/${row.Batch} missing`);
  const [min, max = min] = row["Final yield"].split("–").map(Number);
  assert.deepEqual(batch.yield, { min, max }, `${row["Recipe ID"]}/${row.Batch} yield`);
}

// Exercise the same selection and shopping functions used by the nutrition app.
const appSource = readFileSync(resolve(root, "app.js"), "utf8").replace(/\ninit\(\)\.catch\(error => \{[\s\S]*$/, "");
const context = vm.createContext({});
vm.runInContext(appSource, context);
context.testRecipes = recipes;
context.testIngredients = ingredients;
vm.runInContext("recipes = testRecipes; ingredients = testIngredients; recipesById = Object.fromEntries(recipes.map(r => [r.id, r])); ingredientsById = Object.fromEntries(ingredients.map(i => [i.id, i]));", context);
for (const [amount, expected] of [[0.25, "¼ mug"], [0.5, "½ mug"], [0.75, "¾ mug"], [1.5, "1½ mugs"]]) {
  context.testAmount = amount;
  assert.equal(vm.runInContext("formatAmount(testAmount, 'mug')", context), expected);
}
function shopFor(recipeId, includeCarb = false, choiceSelections = {}, batchId = byId.get(recipeId).batchOptions[0].id) {
  context.testSelection = { recipeId, batchId, repeatCount: 1, cookedCount: 0, includeCarb, choiceSelections };
  return JSON.parse(vm.runInContext("currentWeek = { selections: [testSelection], boughtIngredientIds: [] }; JSON.stringify(collectShoppingEntries().map(entry => ({ id: entry.ingredient.id, requiredAmount: entry.requiredAmount, optionalAmount: entry.optionalAmount })))", context));
}
assert.ok(!shopFor("beef_bolognese").some(item => item.id === "dry_pasta"));
assert.ok(shopFor("beef_bolognese", true).some(item => item.id === "dry_pasta" && item.requiredAmount > 0));
assert.ok(!shopFor("chicken_vegetable_stir_fry").some(item => item.id === "rice" || item.id === "dry_noodles"));
assert.ok(shopFor("chicken_vegetable_stir_fry", false, { accompaniment: "rice" }).some(item => item.id === "rice" && item.requiredAmount > 0));
assert.ok(shopFor("asian_chicken_edamame_rice_bowl").some(item => item.id === "rice" && item.requiredAmount > 0));
for (const recipe of recipes.filter(item => item.nutrition.carbArrangement === "optional")) {
  for (const batch of recipe.batchOptions) {
    assert.ok(!shopFor(recipe.id, false, {}, batch.id).some(item => carbIds.has(item.id)), `${recipe.id}/${batch.id}: optional carb added by default`);
    if (batch.ingredients.some(ref => carbIds.has(ref.ingredientId))) {
      assert.ok(shopFor(recipe.id, true, {}, batch.id).some(item => carbIds.has(item.id) && item.requiredAmount > 0), `${recipe.id}/${batch.id}: selected carb missing`);
    } else {
      const choice = batch.choices.find(item => item.options.some(option => option.ingredients.some(ref => carbIds.has(ref.ingredientId))));
      assert.ok(shopFor(recipe.id, false, { [choice.id]: choice.options[0].id }, batch.id).some(item => carbIds.has(item.id) && item.requiredAmount > 0), `${recipe.id}/${batch.id}: selected choice missing`);
    }
  }
}
for (const recipe of recipes.filter(item => item.nutrition.carbArrangement === "integrated")) {
  for (const batch of recipe.batchOptions) {
    assert.ok(shopFor(recipe.id, false, {}, batch.id).some(item => carbIds.has(item.id) && item.requiredAmount > 0), `${recipe.id}/${batch.id}: integrated carb missing`);
  }
}
assert.equal(byId.get("chicken_lentil_one_pot").nutrition.carbMarker, false);
assert.equal(byId.get("chicken_wrap").steps.at(-1).includes("if using one"), true);
console.log("Nutrition validated: 51 recipes, 64 batches, approved remaining yields and C classes; optional and integrated shopping behaviour passed.");
