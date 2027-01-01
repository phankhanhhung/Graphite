//! Browser frame scheduling for the embedded editor.
use crate::editor_wrapper::EditorWrapper;
use crate::{EDITOR, MESSAGE_BUFFER, NODE_RUNTIME};
use editor::application::Editor;
use editor::messages::prelude::*;
use graphene_std::runtime::Instant;
use std::cell::{Cell, OnceCell};
use std::time::Duration;
use wasm_bindgen::prelude::Closure;

#[derive(Clone, Copy)]
struct Camera {
	view: editor::dispatcher::CameraPreview,
	updated: Instant,
	dragging: bool,
}

thread_local! {
	static CAMERA: Cell<Option<Camera>> = const { Cell::new(None) };
	static CAMERA_INPUT: Cell<bool> = const { Cell::new(false) };
	static RESIZING: Cell<bool> = const { Cell::new(false) };
	static ACTIVE_FRAMES: Cell<u8> = const { Cell::new(30) };
	static FRAME: OnceCell<Closure<dyn FnMut(f64)>> = const { OnceCell::new() };
	static QUEUED: Cell<bool> = const { Cell::new(false) };
	static TIMER_PENDING: Cell<bool> = const { Cell::new(false) };
	static POLL: Closure<dyn FnMut()> = Closure::new(|| {
		TIMER_PENDING.set(false);
		request();
	});
}

fn hint_runtime(active: bool) {
	if let Some(mut guard) = NODE_RUNTIME.try_lock()
		&& let Some(runtime) = guard.as_mut()
	{
		runtime.navigation_input(active);
	}
}

pub fn hint(wrapper: &EditorWrapper, active: bool) {
	CAMERA_INPUT.set(active);
	if !active {
		finish(wrapper);
	}
}

pub fn resize(active: bool) {
	RESIZING.set(active);
	if !active {
		request();
	}
}

pub fn dispatch(editor: &mut Editor, message: Message) -> Vec<FrontendMessage> {
	if matches!(message, Message::Portfolio(PortfolioMessage::AutoSaveAllDocuments)) && (RESIZING.get() || CAMERA.get().is_some()) {
		// Still dispatch the original autosave below, including all edits
		// and the other open documents.
		editor.dispatcher.defer_view_autosave();
	}
	// Wake is also produced by an empty runtime tick. Do not keep the loop
	// active just because it woke itself, or because the autosave clock fired.
	if !matches!(message, Message::Wake | Message::Batched { .. } | Message::Portfolio(PortfolioMessage::AutoSaveAllDocuments)) {
		ACTIVE_FRAMES.set(24);
		request();
	}

	if CAMERA_INPUT.replace(false)
		&& matches!(
			message,
			Message::InputPreprocessor(InputPreprocessorMessage::WheelScroll { .. } | InputPreprocessorMessage::PointerMove { .. })
		) {
		let dragging = matches!(message, Message::InputPreprocessor(InputPreprocessorMessage::PointerMove { .. }));
		if let Some(view) = editor.dispatcher.handle_camera_input(message) {
			CAMERA.set(Some(Camera {
				view,
				updated: Instant::now(),
				dragging,
			}));
		} else {
			hint_runtime(true);
		}
		return std::mem::take(&mut editor.dispatcher.responses);
	}
	editor.handle_message(message)
}

fn current_document() -> Option<DocumentId> {
	EDITOR.with(|slot| slot.try_lock().ok()?.as_ref()?.dispatcher.active_camera_document())
}

fn finish(wrapper: &EditorWrapper) {
	hint_runtime(false);
	if let Some(camera) = CAMERA.take()
		&& Some(camera.view.document) == current_document()
	{
		ACTIVE_FRAMES.set(24);
		wrapper.dispatch(Message::Batched {
			messages: Box::new([
				EventMessage::CanvasTransformed.into(),
				DocumentMessage::PTZUpdate.into(),
				PortfolioMessage::UpdateDocumentWidgets.into(),
			]),
		});
	}
}

/// At most one preview for all pointer samples in a frame. A stale texture,
/// busy runtime or document switch must never defer a real graph update.
pub fn present(wrapper: &EditorWrapper) {
	let Some(camera) = CAMERA.get() else { return };
	// The resize observer is paused. Re-evaluating a wheel gesture at
	// the old surface size here would block the first moves of the gutter.
	if RESIZING.get() {
		return;
	}
	// Pointer-up explicitly finishes a drag. Don't interpret a short pause
	// between steps as release. Keep a fallback in case capture was lost.
	let idle_limit_ms = if camera.dragging { 1000 } else { 180 };
	if !camera.dragging && camera.updated.elapsed().as_millis() >= idle_limit_ms {
		let committed = EDITOR.with(|slot| {
			let mut editor = slot.try_lock().ok()?;
			let mut runtime = NODE_RUNTIME.try_lock()?;
			Some(editor.as_mut()?.dispatcher.settle_scroll(camera.view, runtime.as_mut()?))
		});
		if committed == Some(true) {
			CAMERA.take();
			ACTIVE_FRAMES.set(24);
			wrapper.dispatch(Message::Batched {
				messages: Box::new([
					EventMessage::CanvasTransformed.into(),
					DocumentMessage::RenderRulers.into(),
					DocumentMessage::RenderScrollbars.into(),
					OverlaysMessage::Draw.into(),
				]),
			});
			return;
		}
	}
	if camera.updated.elapsed().as_millis() >= idle_limit_ms
		|| Some(camera.view.document) != current_document()
		|| !NODE_RUNTIME
			.try_lock()
			.is_some_and(|mut guard| guard.as_mut().is_some_and(|runtime| runtime.preview_camera(camera.view)))
	{
		finish(wrapper);
	}
}

fn request() {
	FRAME.with(|slot| {
		if let Some(callback) = slot.get()
			&& !QUEUED.replace(true)
		{
			crate::helpers::request_animation_frame(callback);
		}
	});
}

/// A single outstanding browser frame. Input wakes us immediately, even
/// while an idle poll is pending. Autosave has its own independent timer.
pub fn start(mut run: impl FnMut() + 'static) {
	FRAME.with(|slot| {
		slot.get_or_init(|| {
			Closure::new(move |_: f64| {
				QUEUED.set(false);
				if crate::EDITOR_HAS_CRASHED.load(std::sync::atomic::Ordering::SeqCst) {
					return;
				}
				ACTIVE_FRAMES.set(ACTIVE_FRAMES.get().saturating_sub(1));
				run();
				if ACTIVE_FRAMES.get() > 0
					|| CAMERA.get().is_some()
					|| !MESSAGE_BUFFER.with_borrow(Vec::is_empty)
					|| EDITOR.with(|slot| slot.try_lock().map_or(true, |editor| editor.as_ref().is_some_and(|editor| editor.dispatcher.needs_animation_frames())))
				{
					request();
				} else if !TIMER_PENDING.replace(true) {
					POLL.with(|poll| crate::helpers::set_timeout(poll, Duration::from_millis(200)));
				}
			})
		});
	});
	request();
}
