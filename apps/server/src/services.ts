import { createDb } from "@velkra/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
