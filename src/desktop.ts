// The trusted desktop WebView already runs the reader. Reuse its dictionary,
// matching indexes and local validation instead of bundling them a second time.
export { sample, lookup, rejectionKey, wishlistKey } from './engine'
export { contrast } from './extras'
export { OverlayChecks, overlayModel } from './ai/overlay'
