/**
 * engine/validator.js
 * Startup schema validator for manifest.json, world.json, characters.json,
 * and every story JSON file. Logs actionable guidance without crashing gameplay.
 */

function isStringArray(val) {
  return Array.isArray(val) && val.every((item) => typeof item === 'string');
}

function validateBranchTargets(branches, nodes, contextLabel, errors) {
  if (!Array.isArray(branches)) return;
  branches.forEach((rule, idx) => {
    if (!rule || typeof rule !== 'object') {
      errors.push(`${contextLabel} branch #${idx + 1} must be an object.`);
      return;
    }
    if (rule.ifFlags !== undefined && !isStringArray(rule.ifFlags)) {
      errors.push(`${contextLabel} branch #${idx + 1} "ifFlags" must be an array of strings.`);
    }
    if (rule.requiresFlags !== undefined && !isStringArray(rule.requiresFlags)) {
      errors.push(`${contextLabel} branch #${idx + 1} "requiresFlags" must be an array of strings.`);
    }
    if (rule.forbidsFlags !== undefined && !isStringArray(rule.forbidsFlags)) {
      errors.push(`${contextLabel} branch #${idx + 1} "forbidsFlags" must be an array of strings.`);
    }
    if (rule.next !== undefined && rule.next !== null) {
      if (typeof rule.next !== 'string' || !nodes[rule.next]) {
        errors.push(`${contextLabel} branch #${idx + 1} points to missing node "${rule.next}".`);
      }
    }
  });
}

function validateButton(btn, slotName, nodes, storyLabel, nodeId, errors) {
  if (btn === undefined || btn === null) return;
  const ctx = `${storyLabel} -> node "${nodeId}" -> ${slotName}`;
  if (typeof btn !== 'object') {
    errors.push(`${ctx} must be an object.`);
    return;
  }
  if (typeof btn.label !== 'string' || !btn.label.trim()) {
    errors.push(`${ctx} is missing a non-empty string "label".`);
  }
  if (btn.next !== undefined && btn.next !== null) {
    if (typeof btn.next !== 'string' || !nodes[btn.next]) {
      errors.push(`${ctx} "next" references non-existent node "${btn.next}".`);
    }
  }
  if (btn.setFlags !== undefined && !isStringArray(btn.setFlags)) {
    errors.push(`${ctx} "setFlags" must be an array of flag strings.`);
  }
  if (btn.requiresFlags !== undefined && !isStringArray(btn.requiresFlags)) {
    errors.push(`${ctx} "requiresFlags" must be an array of flag strings.`);
  }
  if (btn.forbidsFlags !== undefined && !isStringArray(btn.forbidsFlags)) {
    errors.push(`${ctx} "forbidsFlags" must be an array of flag strings.`);
  }
  validateBranchTargets(btn.conditionalNext, nodes, `${ctx} conditionalNext`, errors);
  validateBranchTargets(btn.branches, nodes, `${ctx} branches`, errors);
  if (btn.fallback) {
    validateButton(btn.fallback, `${slotName}.fallback`, nodes, storyLabel, nodeId, errors);
  }
}

export function validateContent({ manifest, world, characters, stories, loadErrors = [] }) {
  const errors = [...loadErrors];
  const warnings = [];

  // 1. Manifest checks
  if (!manifest || typeof manifest !== 'object') {
    errors.push('content/manifest.json is missing or not a JSON object.');
  } else {
    if (typeof manifest.world !== 'string' || !manifest.world.trim()) {
      errors.push('manifest.json is missing a string "world" path.');
    }
    if (typeof manifest.characters !== 'string' || !manifest.characters.trim()) {
      errors.push('manifest.json is missing a string "characters" path.');
    }
    if (!Array.isArray(manifest.stories) || manifest.stories.length === 0) {
      warnings.push('manifest.json "stories" array is empty.');
    }
  }

  // 2. World checks
  if (!world || typeof world !== 'object') {
    errors.push('world.json is missing or invalid.');
  } else {
    if (typeof world.title !== 'string' || !world.title.trim()) {
      errors.push('world.json is missing a non-empty "title" string.');
    }
    if (
      world.backgroundImage !== undefined &&
      world.backgroundImage !== null &&
      typeof world.backgroundImage !== 'string'
    ) {
      errors.push('world.json "backgroundImage" must be a file path string or null.');
    }
  }

  // 3. Characters checks
  const charMap = characters && typeof characters === 'object' ? characters : {};
  const charIds = Object.keys(charMap);
  if (charIds.length === 0) {
    errors.push('characters.json defines zero characters.');
  }
  for (const charId of charIds) {
    const ch = charMap[charId];
    if (!ch || typeof ch !== 'object') {
      errors.push(`Character "${charId}" in characters.json must be an object.`);
      continue;
    }
    if (typeof ch.name !== 'string' || !ch.name.trim()) {
      errors.push(`Character "${charId}" is missing a non-empty "name".`);
    }
    if (typeof ch.role !== 'string' || !ch.role.trim()) {
      warnings.push(`Character "${charId}" is missing a "role" subtitle.`);
    }
    if (ch.voicePitch !== undefined && (typeof ch.voicePitch !== 'number' || ch.voicePitch <= 0)) {
      warnings.push(`Character "${charId}" has invalid "voicePitch" (expected positive number).`);
    }
  }

  // 4. Stories checks
  const seenStoryIds = new Set();
  (stories || []).forEach((story, index) => {
    const src = story?._sourcePath || `story[${index}]`;
    if (!story || typeof story !== 'object') {
      errors.push(`${src}: Story file is not a valid JSON object.`);
      return;
    }

    const label = `${src} (${story.id || 'missing-id'})`;
    if (typeof story.id !== 'string' || !story.id.trim()) {
      errors.push(`${src}: Missing required string "id".`);
    } else if (seenStoryIds.has(story.id)) {
      errors.push(`${label}: Duplicate story id "${story.id}".`);
    } else {
      seenStoryIds.add(story.id);
    }

    if (typeof story.title !== 'string' || !story.title.trim()) {
      errors.push(`${label}: Missing required string "title".`);
    }

    // Trigger checks
    if (!story.trigger || typeof story.trigger !== 'object') {
      errors.push(`${label}: Missing required "trigger" object.`);
    } else {
      const { type, delaySeconds, requiresFlags, forbidsFlags } = story.trigger;
      if (type !== 'auto' && type !== 'pin') {
        errors.push(`${label}: trigger.type must be "auto" or "pin" (got "${type}").`);
      }
      if (delaySeconds !== undefined && (typeof delaySeconds !== 'number' || delaySeconds < 0)) {
        warnings.push(`${label}: trigger.delaySeconds should be a non-negative number.`);
      }
      if (requiresFlags !== undefined && !isStringArray(requiresFlags)) {
        errors.push(`${label}: trigger.requiresFlags must be an array of strings.`);
      }
      if (forbidsFlags !== undefined && !isStringArray(forbidsFlags)) {
        errors.push(`${label}: trigger.forbidsFlags must be an array of strings.`);
      }
    }

    // Map pin checks
    if (story.mapPin !== undefined && story.mapPin !== null) {
      const { x, y, label: pinLabel } = story.mapPin;
      if (typeof x !== 'number' || Number.isNaN(x) || x < 0 || x > 1000) {
        errors.push(`${label}: mapPin.x must be a number between 0 and 1000 (got ${x}).`);
      }
      if (typeof y !== 'number' || Number.isNaN(y) || y < 0 || y > 1000) {
        errors.push(`${label}: mapPin.y must be a number between 0 and 1000 (got ${y}).`);
      }
      if (typeof pinLabel !== 'string' || !pinLabel.trim()) {
        warnings.push(`${label}: mapPin.label is missing or empty.`);
      }
    } else if (story.trigger?.type === 'pin') {
      errors.push(`${label}: trigger.type is "pin" so a "mapPin" object is required.`);
    }

    // Nodes checks
    const nodes = story.nodes;
    if (!nodes || typeof nodes !== 'object' || Object.keys(nodes).length === 0) {
      errors.push(`${label}: Missing or empty "nodes" dictionary.`);
      return;
    }

    if (typeof story.startNode !== 'string' || !nodes[story.startNode]) {
      errors.push(`${label}: startNode "${story.startNode}" does not exist in "nodes".`);
    }

    let hasCompletableNode = false;
    for (const [nodeId, node] of Object.entries(nodes)) {
      if (!node || typeof node !== 'object') {
        errors.push(`${label} -> node "${nodeId}" must be an object.`);
        continue;
      }

      if (node.completeStory === true) {
        hasCompletableNode = true;
      }

      if (!node.autoRedirect) {
        if (typeof node.speaker !== 'string' || !charMap[node.speaker]) {
          errors.push(
            `${label} -> node "${nodeId}" references unknown speaker "${node.speaker}".`
          );
        }
        const validText =
          typeof node.text === 'string' ||
          (Array.isArray(node.text) && node.text.length > 0 && node.text.every((t) => typeof t === 'string'));
        if (!validText) {
          errors.push(`${label} -> node "${nodeId}" must provide a "text" string (or array of strings).`);
        }
      }

      if (node.next !== undefined && node.next !== null) {
        if (typeof node.next !== 'string' || !nodes[node.next]) {
          errors.push(`${label} -> node "${nodeId}" "next" points to missing node "${node.next}".`);
        }
      }

      if (node.setFlags !== undefined && !isStringArray(node.setFlags)) {
        errors.push(`${label} -> node "${nodeId}" "setFlags" must be an array of strings.`);
      }

      validateBranchTargets(
        node.conditionalNext,
        nodes,
        `${label} -> node "${nodeId}" conditionalNext`,
        errors
      );
      validateBranchTargets(
        node.branches,
        nodes,
        `${label} -> node "${nodeId}" branches`,
        errors
      );

      validateButton(node.buttonA, 'buttonA', nodes, label, nodeId, errors);
      validateButton(node.buttonB, 'buttonB', nodes, label, nodeId, errors);
    }

    if (!hasCompletableNode) {
      warnings.push(`${label}: No node has "completeStory": true (story can never mark completed).`);
    }
  });

  if (errors.length > 0) {
    console.error('[ContentValidator] Found schema errors in content/:', errors);
  }
  if (warnings.length > 0) {
    console.warn('[ContentValidator] Found authoring warnings in content/:', warnings);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues: [...errors, ...warnings],
  };
}
