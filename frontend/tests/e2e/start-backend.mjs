// Playwright webServer: 빈 e2e DB를 만들고 합성 계정을 넣은 뒤 Django 개발 서버를 띄운다.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backend = resolve(dirname(fileURLToPath(import.meta.url)), "../../../backend");
const venvPy = join(backend, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const python = process.env.PYTHON ?? (existsSync(venvPy) ? venvPy : "python");
const db = join(backend, "e2e.sqlite3");

rmSync(db, { force: true });

rmSync(join(backend, "var", "e2e-assets"), { recursive: true, force: true });

// 외장 하드 대신 쓰는 시험용 저장 위치(운영 화면 백업 시험)
const backupTarget = join(backend, "var", "e2e-backup");

rmSync(backupTarget, { recursive: true, force: true });

mkdirSync(backupTarget, { recursive: true });

const { E2E_USER, E2E_MEMBER } = await import("./e2e-user.ts").catch(() => import("./e2e-user.js"));

const env = {
  ...process.env,
  DJANGO_DEBUG: "1",
  PYTHONUNBUFFERED: "1",
  DJANGO_SECRET_KEY: randomBytes(32).toString("hex"),
  SQLITE_PATH: db,
  ASSET_ROOT: join(backend, "var", "e2e-assets"),
  BACKUP_TARGETS: backupTarget,
  DJANGO_SUPERUSER_PASSWORD: E2E_USER.password,
};

const run = (args) => {
  const r = spawnSync(python, ["manage.py", ...args], { cwd: backend, env, stdio: "inherit" });

  if (r.status !== 0) process.exit(r.status ?? 1);
};

run(["migrate", "--noinput"]);

run(["createsuperuser", "--noinput", "--login_name", E2E_USER.login, "--display_name", E2E_USER.display]);

// 보고서 번호 앞 이니셜(T32, A-84): 이니셜이 없으면 새 보고서를 만들 수 없다. 첫 계정은 createsuperuser가 이니셜을 받지 않아 여기서 넣는다.
run(["shell", "-c", `from apps.accounts.models import User; User.objects.filter(login_name=${JSON.stringify(E2E_USER.login)}).update(initials="RSC"); User.objects.create_user(${JSON.stringify(E2E_MEMBER.login)}, ${JSON.stringify(E2E_MEMBER.display)}, ${JSON.stringify(E2E_MEMBER.password)}, initials="MBR")`]);

spawn(python, ["manage.py", "run_worker", "--interval", "0.5"], { cwd: backend, env, stdio: "inherit" });

spawn(python, ["manage.py", "runserver", "127.0.0.1:8000", "--noreload"], { cwd: backend, env, stdio: "inherit" });
