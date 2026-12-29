import assert from "node:assert/strict";
import { test } from "node:test";
import { hash } from "bcryptjs";
import { authenticate, loginName, newPassword } from "../src/lib/identity.ts";

const login = "studio.test-1";
const password = "test only ";
const passwordHash = await hash(password, 4);
const account = { id: "fixture", passwordHash, isBlocked: false };

function database(result) {
  return {
    user: {
      findUnique: async ({ where }) => {
        assert.deepEqual(where, { login });
        return result;
      },
    },
  };
}

test("login and registration use the same normalized name", () => {
  assert.equal(loginName.parse(" Studio.Test-1 "), login);
  for (const value of ["", "abc", "АБВГ", "user name", "x".repeat(51)]) {
    assert.equal(loginName.safeParse(value).success, false);
  }
});

test("registration respects the bcrypt byte limit for UTF-8", () => {
  assert.equal(newPassword.safeParse("я".repeat(36)).success, true);
  assert.equal(newPassword.safeParse("я".repeat(37)).success, false);
});

test("sign-in returns only the account id and preserves password whitespace", async () => {
  assert.equal(await authenticate(database(account), {
    login: " STUDIO.TEST-1 ", password,
  }), account.id);
  assert.equal(await authenticate(database(account), {
    login, password: password.trim(),
  }), null);
});

test("blocked and unknown accounts produce the same result", async () => {
  for (const result of [{ ...account, isBlocked: true }, null]) {
    assert.equal(await authenticate(database(result), { login, password }), null);
  }
});

test("invalid form data is rejected before a database lookup", async () => {
  for (const input of [{}, { login, password: null }, { login: "   ", password }]) {
    assert.equal(await authenticate({}, input), null);
  }
});
