import base from './playwright.config.mjs';
export default {...base,webServer:{...base.webServer,command:'node node_modules/vite/bin/vite.js --config vite.product.config.ts --configLoader runner --port 5173'}};
