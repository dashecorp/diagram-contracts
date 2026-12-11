// Fixed build-time configuration. Keep dotted identifiers whole and measure labels with local fonts.
export const TIMEOUT_MS = 30000;
export const WRAPPING_WIDTH = 480;
export const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';

export const BASE = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  theme: 'base',
  fontFamily: FONT,
  fontSize: 18,
  flowchart: {
    htmlLabels: false, wrappingWidth: WRAPPING_WIDTH, curve: 'linear',
    nodeSpacing: 34, rankSpacing: 32, padding: 10, diagramPadding: 8,
  },
  sequence: {
    diagramMarginX: 8, actorMargin: 22, width: 108, height: 44, messageMargin: 32,
    actorFontWeight: 'bold',
  },
  deterministicIds: true,
  maxTextSize: 50000,
  maxEdges: 500,
};

const palette = {
  light: {
    paper: '#f8fbfd', ink: '#142e43', node: '#e8f2f9', border: '#386783', edge: '#36596e',
    store: '#c9ece4', storeRule: '#266858', event: '#eee6f8', eventRule: '#70528b',
    label: '#dae8f1', actor: '#d7e8f4', actorInk: '#142e43',
  },
  dark: {
    paper: '#101d28', ink: '#eaf4fb', node: '#20374a', border: '#8eb7d1', edge: '#a1bfd1',
    store: '#17433e', storeRule: '#7ccbb8', event: '#3d304f', eventRule: '#c9a9e3',
    label: '#294154', actor: '#29465c', actorInk: '#eaf4fb',
  },
};

function variables(p, darkMode) {
  return {
    darkMode, fontFamily: FONT, fontSize: `${BASE.fontSize}px`, background: p.paper,
    primaryColor: p.node, mainBkg: p.node, secondaryColor: p.store, tertiaryColor: p.event,
    primaryTextColor: p.ink, textColor: p.ink, nodeTextColor: p.ink, titleColor: p.ink,
    primaryBorderColor: p.border, nodeBorder: p.border, clusterBkg: p.paper, clusterBorder: p.border,
    lineColor: p.edge, arrowheadColor: p.edge, defaultLinkColor: p.edge, edgeLabelBackground: p.label,
    actorBkg: p.actor, actorTextColor: p.actorInk, actorBorder: p.border, actorLineColor: p.edge,
    signalColor: p.edge, signalTextColor: p.ink, sequenceNumberColor: p.paper,
    labelBoxBkgColor: p.event, labelBoxBorderColor: p.eventRule, labelTextColor: p.ink, loopTextColor: p.ink,
    noteBkgColor: p.event, noteBorderColor: p.eventRule, noteTextColor: p.ink,
    activationBkgColor: p.store, activationBorderColor: p.storeRule,
  };
}

export const THEMES = { light: variables(palette.light, false), dark: variables(palette.dark, true) };

// The SVG's own background (render.mjs backgroundColor): the theme's paper, the colour of the diagram card in
// assets/custom.scss, so a diagram opened full size reads as it does in its card.
export const paperOf = (theme) => palette[theme].paper;

// Classic shapes in the pinned renderer. Its cylinder path carries the cap's label offset.
// Scope fills to the shape itself, leaving embedded label backgrounds and edge markers alone.
const themeCSS = (p) => `
  .node > rect.basic.label-container { stroke-width: 1.25px; }
  .node > path.outer-path[label-offset-y] { fill: ${p.store}; stroke: ${p.storeRule}; stroke-width: 1.75px; }
  .node > polygon.label-container { fill: ${p.event}; stroke: ${p.eventRule}; stroke-width: 1.75px; }
  .edgeLabel rect.background { fill: ${p.label}; opacity: 1; rx: 2px; ry: 2px; }
  .edgeLabel text { fill: ${p.ink}; }
  .cluster rect { stroke-dasharray: 5 3; }
  rect.actor { stroke-width: 1.5px; rx: 2px; ry: 2px; }
  .actor-man line, .actor-man circle { stroke: ${p.border}; }
  line.actor-line { stroke-width: 1px; stroke-dasharray: 4 4; }
`;

export const mermaidConfig = (hash, theme) => ({
  ...BASE, deterministicIDSeed: hash, themeVariables: THEMES[theme], themeCSS: themeCSS(palette[theme]),
});
