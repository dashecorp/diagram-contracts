// The fixture repository's plugin: one generator, which no kit file knows, so a block it writes shows the plugin was
// loaded. It imports nothing.
export function docsPlugin() {
  return {
    ruleIds: ['FIXTURE-1'],
    generated: {
      source: { generators: new Map([['greeting', () => 'Hello from the plugin.']]), projectSourceLink: /(?!)/ },
      write: 'node vendor/docs-kit/docs-kit.ts write',
    },
  }
}
