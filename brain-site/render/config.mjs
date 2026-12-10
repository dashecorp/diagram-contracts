// The kit's fixed Mermaid configuration for the render job (render.mjs), kept apart so the kit's tests can check it
// without Mermaid or Chrome: securityLevel strict, htmlLabels off (plain SVG text, no foreignObject), deterministic
// ids, the default size limits, the kit's light and dark tokens. A flowchart label wraps only past wrappingWidth, so
// a long dotted name (Library.Common.Tests.csproj) stays on one line; Mermaid splits a single word only when it alone
// is wider than that.
export const TIMEOUT_MS = 30000;
export const WRAPPING_WIDTH = 480; // Mermaid's default is 200
export const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
export const BASE = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  flowchart: { htmlLabels: false, wrappingWidth: WRAPPING_WIDTH },
  deterministicIds: true,
  maxTextSize: 50000,
  maxEdges: 500,
  theme: 'base',
};
// The kit's light and dark tokens (quartz.config.yaml and assets/custom.scss).
export const THEMES = {
  light: {
    darkMode: false, fontFamily: FONT, background: '#ffffff', primaryColor: '#ffffff', primaryTextColor: '#1d1d1f',
    primaryBorderColor: '#4338ca', lineColor: '#595959', textColor: '#1d1d1f', secondaryColor: '#dbd4ec',
    tertiaryColor: '#f5f5f7', mainBkg: '#ffffff', nodeBorder: '#4338ca', clusterBkg: '#f5f5f7', clusterBorder: '#8b8397',
    edgeLabelBackground: '#f5f5f7', actorBkg: '#ffffff', actorBorder: '#4338ca', actorTextColor: '#1d1d1f',
    actorLineColor: '#8b8397', signalColor: '#1d1d1f', signalTextColor: '#1d1d1f', labelBoxBkgColor: '#dbd4ec',
    labelBoxBorderColor: '#4338ca', labelTextColor: '#1d1d1f', loopTextColor: '#1d1d1f', noteBkgColor: '#ffc092',
    noteBorderColor: '#1d1d1f', noteTextColor: '#1d1d1f', activationBkgColor: '#dbd4ec',
    activationBorderColor: '#4338ca', sequenceNumberColor: '#ffffff',
  },
  dark: {
    darkMode: true, fontFamily: FONT, background: '#151121', primaryColor: '#151121', primaryTextColor: '#f5f0ff',
    primaryBorderColor: '#c4a4ff', lineColor: '#beb4d0', textColor: '#f5f0ff', secondaryColor: '#1d1730',
    tertiaryColor: '#0c0a12', mainBkg: '#151121', nodeBorder: '#c4a4ff', clusterBkg: '#1d1730', clusterBorder: '#736a85',
    edgeLabelBackground: '#1d1730', actorBkg: '#151121', actorBorder: '#c4a4ff', actorTextColor: '#f5f0ff',
    actorLineColor: '#736a85', signalColor: '#f5f0ff', signalTextColor: '#f5f0ff', labelBoxBkgColor: '#1d1730',
    labelBoxBorderColor: '#c4a4ff', labelTextColor: '#f5f0ff', loopTextColor: '#f5f0ff', noteBkgColor: '#392e4c',
    noteBorderColor: '#ffc092', noteTextColor: '#f5f0ff', activationBkgColor: '#392e4c',
    activationBorderColor: '#c4a4ff', sequenceNumberColor: '#0c0a12',
  },
};

// The configuration for one diagram and theme.
export const mermaidConfig = (hash, theme) => ({ ...BASE, deterministicIDSeed: hash, themeVariables: THEMES[theme] });
