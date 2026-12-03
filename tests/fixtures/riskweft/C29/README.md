# C29 diagnostics fixtures

Repository-authored Apache-2.0 synthetic architecture and synthetic secret sentinels only. Tests use isolated browser contexts and temporary loopback servers. Diagnostics export never contains source model, credentials, paths or raw exception messages. Explicit read probe may create an empty store in a fresh profile; no accepted record is changed. Tests exercise actual storage reads and real worker restart; injected provider faults are controlled negative scenarios.
