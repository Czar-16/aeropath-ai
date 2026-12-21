# AeroPath AI portfolio copy

## Short description

An interactive 3D route-planning studio. Edit obstacles and flight constraints, compare validated routes, and inspect A* search and mathematical infeasibility proofs.

## Project description

AeroPath AI turns a TypeScript navigation engine into a browser studio for testing routes through editable 3D spaces. It searches for waypoint paths, measures continuous clearance from obstacle boxes, and ranks distinct routes by length or clearance. A live inspector shows actual expanded nodes and the closest points that determine clearance. When a wall proves a crossing is impossible, the viewport shows the separating plane.

Manual mode runs in a browser worker without provider credentials. Optional AI mode interprets natural language with native tools on the server and sends validated scene changes to the same engine. Visitors can try six original scenes, edit endpoints and obstacles, and save or share work as JSON.

## Project details

- **Role** Design and full-stack engineering
- **Stack** TypeScript, Next.js App Router, React Three Fiber, Three.js, Drei, Zustand, Zod, Tailwind CSS, Motion, Vitest, and Playwright
- **Repository** [Czar-16/aeropath-ai](https://github.com/Czar-16/aeropath-ai)
- **Social preview** The application renders a 1200 × 630 Open Graph and Twitter image using the planner’s Central Obstacle routes.
- **Screenshot subjects** Desktop studio with the Central Obstacle preset, mobile studio with the viewport and controls, and the separating-wall proof from Impossible Crossing.
