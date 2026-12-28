"""Local execution budget and authenticated operator cancellation.

Adapter calls run with no database handle; cancelled/late results never enter the
audit ledger. The bounded executor prevents abandoned inference from creating an
unbounded queue. Cancellation is cooperative at the result/transaction boundary:
an adapter's external computation can outlive cancellation, but cannot publish
results. The prototype uses one API process (as in its documented deployment).
"""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from contextlib import contextmanager
from threading import BoundedSemaphore, Event, Lock, RLock
from time import monotonic

from backend.adapters import AdapterError

_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="aegis-inference")
_SLOTS = BoundedSemaphore(4)


class ExecutionControl:
    def __init__(self) -> None:
        self.freeze_pending = Event()
        self.operator_lock = RLock()
        self.completion_lock = Lock()


class ExecutionBudget:
    def __init__(self, seconds: float, control: ExecutionControl | None) -> None:
        self.deadline = monotonic() + max(0.0, seconds)
        self.control = control

    def checkpoint(self) -> None:
        if self.control is not None and self.control.freeze_pending.is_set():
            raise AdapterError("execution_frozen", "Execution cancelled by operator containment")
        if monotonic() >= self.deadline:
            raise AdapterError("execution_timeout", "Task exceeded its execution time budget")

    @contextmanager
    def completing(self) -> Iterator[None]:
        # Freeze intent and final success have one local linearization point.
        # No slow inference runs under this lock.
        if self.control is None:
            self.checkpoint()
            yield
        else:
            with self.control.completion_lock:
                self.checkpoint()
                yield

    def call[T](self, operation: Callable[[], T]) -> T:
        self.checkpoint()
        if not _SLOTS.acquire(blocking=False):
            raise AdapterError("adapter_busy", "Adapter worker capacity exhausted")
        try:
            future = _POOL.submit(operation)
        except BaseException:
            _SLOTS.release()
            raise
        future.add_done_callback(lambda _: _SLOTS.release())
        try:
            while True:
                self.checkpoint()
                try:
                    result = future.result(timeout=max(0.0, min(0.02, self.deadline - monotonic())))
                except FutureTimeout:
                    if future.done():
                        # Distinguish an exception raised by the adapter itself from
                        # the polling wait timeout.
                        result = future.result()
                    else:
                        continue
                self.checkpoint()
                return result
        finally:
            future.cancel()
