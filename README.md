# FilmBrain

The canonical app checkout is `C:\Users\miles\filmbrain`.

In PowerShell, start the desktop app with:

```powershell
cd C:\Users\miles\filmbrain
npm start
```

Install dependencies once with `npm install`. Run the test suite with `npm test`.

The schedule UI has one output: a standalone `.html` file. In the Figma plugin, export captures the current schedule pages—including canvas edits—and embeds them in the HTML file. The file opens in a regular browser without Figma.

To load the plugin in Figma, import `figma-plugin\manifest.json` from **Plugins → Development → Import plugin from manifest…**.
