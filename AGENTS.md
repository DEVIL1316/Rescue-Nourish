## Architecture decisions

- Community and one-to-one chat use authenticated database RPCs and persisted, scope-separated message rows; private attachment data is validated and sanitized before storage.