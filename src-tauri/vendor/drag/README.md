# drag 2.1.1 vendor patch

DirDeck vendors [CrabNebula drag-rs](https://github.com/crabnebula-dev/drag-rs) version 2.1.1 under MIT or Apache 2.0.

- macOS sizes the preview in display points and anchors its top-left corner to the pointer.
- Linux uses the same GTK 0.19 bindings as Tauri 2.13. The drag source offers encoded file URIs until GTK finishes the transfer.
- Windows releases Shell item ID lists after creating the data object, balances OLE initialization, and passes straight-alpha previews to the Shell drag-image helper.
