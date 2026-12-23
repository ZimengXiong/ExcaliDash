import fs from "node:fs";
import {
  APP_ROOT,
  PROVIDER,
  buildFrontend,
  generatePrismaClient,
  temporaryDirectory,
} from "./tests/simulators/stack";

export default async function globalSetup() {
  const bundle = temporaryDirectory("bundle");
  process.env.SIM_FRONTEND_BUNDLE = bundle;
  console.log(`[simulators] building ${APP_ROOT} for ${PROVIDER}`);
  await Promise.all([generatePrismaClient(PROVIDER), buildFrontend(bundle)]);
  return async () => {
    fs.rmSync(bundle, { recursive: true, force: true });
    if (PROVIDER !== "sqlite") await generatePrismaClient("sqlite");
  };
}
