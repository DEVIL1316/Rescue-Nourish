## Architecture decisions

- Community and one-to-one chat use authenticated database RPCs and persisted, scope-separated message rows; private location, donation, and compressed image attachments are validated and sanitized before storage.