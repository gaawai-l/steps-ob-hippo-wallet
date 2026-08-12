# steps-ob-hippo-wallet

Hippo FinTech Wallet — a Third-Party Service Provider (TSP) that calls the simulated
banks' HKMA-style Open APIs and turns them into consumer workflows.

Implements the eight simulated use cases from the exercise:

1. Rate aggregation (Phase 1)
2. One-click credit card applications to all four banks (Phase 2)
3. Consolidated account aggregation (Phase 3)
4. POS smart discount — auto-selects the best dining card (Phase 4)
5. Instant credit limit boost (Phase 3 & 4)
6. Smart bill splitting over FPS (Phase 4)
7. Point stacking & offset (Phase 3 & 4)
8. Micro-wealth round-up investment (Phase 4)

Node standard library only. Runs on `$PORT` (default 8080) and reads the banks API
base from `$BANKS_API_URL`.

    docker build -t steps-ob-hippo-wallet .
    docker run --rm -p 8081:8080 -e BANKS_API_URL=http://host.docker.internal:8080 steps-ob-hippo-wallet
