/**
 * engine/loader.js
 * Strictly data-driven content loader. Reads content/manifest.json first, then
 * fetches world settings, character definitions, and modular story files.
 */

async function fetchJsonFile(path, loadErrors) {
  try {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) {
      loadErrors.push(`Failed to load "${path}" (HTTP ${response.status}).`);
      return null;
    }
    try {
      return await response.json();
    } catch (parseErr) {
      loadErrors.push(`Invalid JSON syntax in "${path}": ${parseErr.message}`);
      return null;
    }
  } catch (networkErr) {
    loadErrors.push(`Network error loading "${path}": ${networkErr.message}`);
    return null;
  }
}

export async function loadGameContent(manifestPath = './content/manifest.json') {
  const loadErrors = [];
  const manifest = await fetchJsonFile(manifestPath, loadErrors);

  if (!manifest || typeof manifest !== 'object') {
    return {
      manifest: null,
      world: { title: 'DISPATCH SYSTEM OFFLINE' },
      characters: {},
      stories: [],
      loadErrors,
    };
  }

  const worldPromise =
    typeof manifest.world === 'string'
      ? fetchJsonFile(manifest.world, loadErrors)
      : Promise.resolve(null);

  const charactersPromise =
    typeof manifest.characters === 'string'
      ? fetchJsonFile(manifest.characters, loadErrors)
      : Promise.resolve(null);

  const storyPaths = Array.isArray(manifest.stories) ? manifest.stories : [];
  const storiesPromise = Promise.all(
    storyPaths.map(async (storyPath) => {
      if (typeof storyPath !== 'string') {
        loadErrors.push(`Manifest "stories" contains a non-string entry: ${JSON.stringify(storyPath)}`);
        return null;
      }
      const storyData = await fetchJsonFile(storyPath, loadErrors);
      if (storyData && typeof storyData === 'object') {
        Object.defineProperty(storyData, '_sourcePath', {
          value: storyPath,
          enumerable: false,
          configurable: true,
        });
      }
      return storyData;
    })
  );

  const [world, characters, rawStories] = await Promise.all([
    worldPromise,
    charactersPromise,
    storiesPromise,
  ]);

  return {
    manifest,
    world: world || { title: 'COASTAL CITY • WORLD MAP' },
    characters: characters || {},
    stories: rawStories.filter(Boolean),
    loadErrors,
  };
}
