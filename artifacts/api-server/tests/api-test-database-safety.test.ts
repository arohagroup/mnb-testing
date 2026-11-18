import { describe, expect, it } from "vitest";
import { assertIsolatedDatabaseTarget } from "../../../lib/db/src/database-target";

describe("API test database isolation", () => {
  it("allows only a target distinct from every configured app database", () => {
    expect(() => assertIsolatedDatabaseTarget(
      "postgres://tester:secret@test-branch.example/db",
      [
        "postgres://app:secret@live.example/db",
        "postgres://backup:secret@backup.example/db",
      ],
    )).not.toThrow();
  });

  it("blocks a target that matches the app or backup database", () => {
    expect(() => assertIsolatedDatabaseTarget(
      "postgres://tester:secret@live.example/db",
      [
        "postgres://app:secret@live.example/db",
        "postgres://backup:secret@backup.example/db",
      ],
    )).toThrow(/matches an app, production, or backup database/);

    expect(() => assertIsolatedDatabaseTarget(
      "postgres://tester:secret@backup.example/db",
      ["postgres://app:secret@live.example/db", "postgres://backup:secret@backup.example/db"],
    )).toThrow(/matches an app, production, or backup database/);
  });

  it("fails closed when it cannot establish a comparison target", () => {
    expect(() => assertIsolatedDatabaseTarget(
      "postgres://tester:secret@test-branch.example/db",
      [],
    )).toThrow(/Cannot verify/);
  });
});
