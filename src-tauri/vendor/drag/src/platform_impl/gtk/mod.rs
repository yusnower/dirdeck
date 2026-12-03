// Copyright 2023-2023 CrabNebula Ltd.
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use crate::{CursorPosition, DragItem, DragMode, DragResult, Error, Image, Options};
use gtk::{
    gdk, gdk_pixbuf, gio,
    glib::Propagation,
    prelude::{
        DeviceExt, DragContextExtManual, FileExt, ObjectExt, PixbufLoaderExt, SeatExt, WidgetExt,
    },
};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

pub fn start_drag<F: Fn(DragResult, CursorPosition) + Send + 'static>(
    window: &gtk::ApplicationWindow,
    item: DragItem,
    image: Image,
    on_drop_callback: F,
    options: Options,
) -> crate::Result<()> {
    let action = match options.mode {
        DragMode::Copy => gdk::DragAction::COPY,
        DragMode::Move => gdk::DragAction::MOVE,
    };
    let DragItem::Files(paths) = item else {
        return Err(Error::EmptyTargetList);
    };
    let uris: Vec<_> = paths.iter().map(|p| gio::File::for_path(p).uri()).collect();
    let targets = gtk::TargetList::new(&[]);
    targets.add_uri_targets(0);
    let context = window
        .drag_begin_with_coordinates(&targets, action, 1, None, -1, -1)
        .ok_or(Error::FailedToStartDrag)?;

    let data_context = context.downgrade();
    let data = window.connect_drag_data_get(move |_, drag, selection, _, _| {
        if data_context.upgrade().as_ref() == Some(drag) {
            let uris: Vec<_> = uris.iter().map(|uri| uri.as_str()).collect();
            selection.set_uris(&uris);
        }
    });

    let failed = Rc::new(Cell::new(false));
    let record_failure = failed.clone();
    let failure_context = context.downgrade();
    let failed_handler = window.connect_drag_failed(move |_, drag, _| {
        if failure_context.upgrade().as_ref() == Some(drag) {
            record_failure.set(true);
            if options.skip_animatation_on_cancel_or_failure {
                return Propagation::Stop;
            }
        }
        Propagation::Proceed
    });

    // A destination can request the URI list after GDK reports drop-performed.
    // Keep the data source alive until GTK ends the actual transfer.
    let handlers = Rc::new(RefCell::new(vec![data, failed_handler]));
    let cleanup = handlers.clone();
    let end_context = context.downgrade();
    let end = window.connect_drag_end(move |window, drag| {
        if end_context.upgrade().as_ref() != Some(drag) {
            return;
        }
        let result = if failed.get() {
            DragResult::Cancel
        } else {
            DragResult::Dropped
        };
        let position = window
            .display()
            .default_seat()
            .and_then(|s| s.pointer())
            .map(|cursor| {
                let (_, x, y) = cursor.position();
                CursorPosition { x, y }
            })
            .unwrap_or(CursorPosition { x: 0, y: 0 });
        on_drop_callback(result, position);
        for handler in cleanup.take() {
            window.disconnect(handler);
        }
    });
    handlers.borrow_mut().push(end);

    let icon = match image {
        Image::Raw(bytes) => image_binary_to_pixbuf(&bytes),
        Image::File(path) => std::fs::read(path)
            .ok()
            .and_then(|bytes| image_binary_to_pixbuf(&bytes)),
    };
    if let Some(icon) = icon {
        context.drag_set_icon_pixbuf(&icon, 0, 0);
    }
    Ok(())
}

fn image_binary_to_pixbuf(data: &[u8]) -> Option<gdk_pixbuf::Pixbuf> {
    let loader = gdk_pixbuf::PixbufLoader::new();
    loader
        .write(data)
        .and_then(|_| loader.close())
        .map_err(|_| ())
        .and_then(|_| loader.pixbuf().ok_or(()))
        .ok()
}
