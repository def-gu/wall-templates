// Shared-state leaf module: main (window opening), draw (drawing interception) and
// settings-menu look here without importing each other. Shape drawing mode is active
// while the template palette is rendered.
export const WT = { palette: null, settings: null };

export const isTemplateMode = () => WT.palette?.rendered === true;
