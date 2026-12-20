# Rust engine for the classroom

The classroom can solve runs with the OpenFOAM Studio engine (`foam-engine`)
as well as with OpenFOAM 13. Students pick the engine above the Run button.

The engine is built from the **private** solver repository and is never
committed here (`.gitignore` keeps it out). To turn the choice on, put a Linux
x86-64 build of it at:

    classroom/engine/foam-engine

before building the classroom image, or point `OFS_RUST_ENGINE` at it when
running the server from source. Without it the server offers OpenFOAM only,
exactly as before.

The image runs on Debian bookworm, so build the engine there too:

    docker run --rm -v "$SOLVER_REPO":/src -v /tmp/fe-target:/target -w /src \
      -e CARGO_TARGET_DIR=/target rust:1-bookworm cargo build --release -p foam-engine
    cp /tmp/fe-target/release/foam-engine classroom/engine/foam-engine

Results from the engine are stored under their own hash, tied to the exact
engine build, so OpenFOAM and engine results of the same settings sit side by
side, and a new engine build never reuses an old engine result.
