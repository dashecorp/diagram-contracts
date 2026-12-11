// Fixed build-time configuration. Keep dotted identifiers whole and measure labels with local fonts.
export const TIMEOUT_MS = 30000;
export const WRAPPING_WIDTH = 480;
export const FONT = 'Georgia, "Liberation Serif", serif';

export const BASE = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  theme: 'base',
  fontFamily: FONT,
  fontSize: 19,
  flowchart: {
    htmlLabels: false, wrappingWidth: WRAPPING_WIDTH, curve: 'basis',
    nodeSpacing: 40, rankSpacing: 38, padding: 12, diagramPadding: 8,
  },
  sequence: {
    diagramMarginX: 8, actorMargin: 28, width: 112, height: 46, messageMargin: 40,
    actorFontWeight: 'bold',
  },
  deterministicIds: true,
  maxTextSize: 50000,
  maxEdges: 500,
};

const palette = {
  light: {
    paper: '#fffbf3', ink: '#36251f', node: '#faeddb', border: '#765341', edge: '#633d35',
    store: '#efd193', storeRule: '#79591d', event: '#f4d0c4', eventRule: '#903e32',
    label: '#633d35', actor: '#652f35', actorInk: '#fff8eb',
  },
  dark: {
    paper: '#241d1c', ink: '#fff4e3', node: '#41332c', border: '#d7ac8e', edge: '#e2b9a2',
    store: '#514026', storeRule: '#eac57c', event: '#542f2c', eventRule: '#efa997',
    label: '#e2b9a2', actor: '#f0c6b6', actorInk: '#38201d',
  },
};

function variables(p, darkMode) {
  return {
    darkMode, fontFamily: FONT, fontSize: `${BASE.fontSize}px`, background: p.paper,
    primaryColor: p.node, mainBkg: p.node, secondaryColor: p.store, tertiaryColor: p.event,
    primaryTextColor: p.ink, textColor: p.ink, nodeTextColor: p.ink, titleColor: p.ink,
    primaryBorderColor: p.border, nodeBorder: p.border, clusterBkg: p.paper, clusterBorder: p.border,
    lineColor: p.edge, arrowheadColor: p.edge, defaultLinkColor: p.edge, edgeLabelBackground: p.label,
    actorBkg: p.actor, actorTextColor: p.ink, actorBorder: p.border, actorLineColor: p.edge,
    signalColor: p.edge, signalTextColor: p.ink, sequenceNumberColor: p.paper,
    labelBoxBkgColor: p.event, labelBoxBorderColor: p.eventRule, labelTextColor: p.ink, loopTextColor: p.ink,
    noteBkgColor: p.event, noteBorderColor: p.eventRule, noteTextColor: p.ink,
    activationBkgColor: p.store, activationBorderColor: p.storeRule,
  };
}

export const THEMES = { light: variables(palette.light, false), dark: variables(palette.dark, true) };

// Classic shapes in the pinned renderer. Its cylinder path carries the cap's label offset.
// Scope fills to the shape itself, leaving embedded label backgrounds and edge markers alone.
const themeCSS = (p) => `
  .node > rect.basic.label-container { stroke-width: 2px; }
  .node > path.outer-path[label-offset-y] { fill: ${p.store}; stroke: ${p.storeRule}; stroke-width: 2.5px; }
  .node > polygon.label-container { fill: ${p.event}; stroke: ${p.eventRule}; stroke-width: 2.5px; }
  .edgeLabel rect.background { fill: ${p.label}; opacity: 1; rx: 4px; ry: 4px; }
  .edgeLabel text { fill: ${p.paper}; }
  .cluster rect { stroke-dasharray: 2 3; }
  rect.actor { stroke-width: 2px; rx: 4px; ry: 4px; }
  .actor-man line, .actor-man circle { stroke: ${p.edge}; }
  text.actor.actor-box, text.actor.actor-box > tspan { fill: ${p.actorInk}; stroke: none; }
  text.messageText { paint-order: stroke; stroke: ${p.paper}; stroke-width: 3px; stroke-linejoin: round; }
  line.actor-line { stroke-width: 1px; stroke-dasharray: 2 4; }
`;

export const mermaidConfig = (hash, theme) => ({
  ...BASE, deterministicIDSeed: hash, themeVariables: THEMES[theme], themeCSS: themeCSS(palette[theme]),
});
