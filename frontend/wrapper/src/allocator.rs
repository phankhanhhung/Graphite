//! Amortize memory.grow on the single-threaded browser build. A large SVG
//! and its editable history can otherwise grow linear memory one 64 KiB page
//! at a time. Use the same allocator as Rust's WebAssembly runtime, growing on
//! demand in 4 MiB chunks without estimating file size or skipping snapshots.

use dlmalloc::Dlmalloc;
use spin::Mutex;
use std::alloc::{GlobalAlloc, Layout};

struct Heap(Mutex<Dlmalloc>);

#[global_allocator]
static HEAP: Heap = {
	let mut heap = Dlmalloc::new();
	assert!(heap.set_granularity(4 * 1024 * 1024));
	Heap(Mutex::new(heap))
};

// SAFETY: The mutex serializes all access to the sole allocator and doesn't
// allocate. Each call forwards the original pointer and layout unchanged,
// including alignment for SIMD values. Allocation failures propagate as null.
unsafe impl GlobalAlloc for Heap {
	unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
		unsafe { self.0.lock().malloc(layout.size(), layout.align()) }
	}

	unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
		unsafe { self.0.lock().calloc(layout.size(), layout.align()) }
	}

	unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
		unsafe { self.0.lock().free(ptr, layout.size(), layout.align()) }
	}

	unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
		unsafe { self.0.lock().realloc(ptr, layout.size(), layout.align(), new_size) }
	}
}
