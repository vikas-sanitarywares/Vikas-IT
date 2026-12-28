# Research: Automatic Refresh After an Update

- **How to notice a new version. Decision**: compare the file names in `/`. Every build that changes a screen
  gives new names. **Alternatives**: `API_VERSION` changes only with the API, so new screens would be missed; a
  version number raised by hand can be forgotten; push messages need a server that stays connected, which
  Vercel functions don't.
- **When to refresh. Decision**: after 30 seconds without a key or click, on return to the tab, or on opening
  another page. **Alternative**: at once, which can cut off a scan.
- **Scanning screens. Decision**: marked `data-scan`; only the 30 quiet seconds count there. The browser check
  showed a scan lost when the refresh began on return to the window.
- **How to know work is unfinished. Decision**: look at the page itself, plus a `data-keep` mark where work is
  held in memory only. A new form is then covered without extra code. **Alternative**: each screen reports its
  own state, which is easy to forget on a new screen.
- **Loops. Decision**: remember the version refreshed to; not again for it within 5 minutes.
- **Shop PC**: the app window serves new screens before it is restarted. The existing notice covers this.
