from __future__ import annotations

from argparse import ArgumentParser


def main() -> None:
    parser = ArgumentParser(description="Run the amstramdam development server")
    parser.add_argument(
        "-d", "--debug", action="store_true", help="Enable debug mode and debug room"
    )
    parser.add_argument("--threading", action="store_true", help="Use threading async mode")
    parser.add_argument("--host", default=None, help="Bind host (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=None, help="Bind port (default: 8000)")
    args = parser.parse_args()

    async_mode = "threading" if (args.threading or args.debug) else "gevent"
    if async_mode == "gevent":
        from gevent import monkey

        monkey.patch_all()

    from amstramdam import create_app
    from amstramdam.settings import Settings

    overrides: dict[str, object] = {"debug": args.debug, "async_mode": async_mode}
    if args.host is not None:
        overrides["host"] = args.host
    if args.port is not None:
        overrides["port"] = args.port

    settings = Settings(**overrides)  # type: ignore[arg-type]
    runtime = create_app(settings)

    if args.debug:
        _name, game = runtime.manager.create_game(
            dataset_name="paris_subway",
            n_runs=3,
            is_permanent=True,
            run_duration=5,
            wait_duration=4,
            force_name="__debug__",
        )
        for _ in range(3):
            game.add_player()
        print(f"Debug game created at http://{settings.host}:{settings.port}/game/__debug__")

    runtime.socketio.run(
        runtime.app,
        host=settings.host,
        port=settings.port,
        debug=settings.debug,
        allow_unsafe_werkzeug=args.debug,
    )


if __name__ == "__main__":
    main()
