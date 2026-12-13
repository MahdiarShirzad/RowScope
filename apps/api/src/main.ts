import "reflect-metadata";

import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.setGlobalPrefix("api");
  app.enableShutdownHooks();

  const host = config.getOrThrow<string>("HOST");
  const port = config.getOrThrow<number>("PORT");

  await app.listen(port, host);
}

await bootstrap();
