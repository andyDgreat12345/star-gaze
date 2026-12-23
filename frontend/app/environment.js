export const hostedDemo = document.documentElement.dataset.edition === 'browser'
export const browserWorkspace = hostedDemo || location.protocol === 'file:'
