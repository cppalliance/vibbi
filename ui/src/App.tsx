import Shell from "./shell/Shell";

// The app is just the static docking shell for this milestone. Panel contents,
// side-bar views, and the menu/status bars are placeholders; the editor area
// and bottom panel are real Dockview groups with persisted layout.
function App() {
  return <Shell />;
}

export default App;
