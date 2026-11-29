import { Global, Module } from "@nestjs/common";
import { Mailer } from "./mailer";
import { StoreBrand } from "./store-brand";

@Global()
@Module({ providers: [Mailer, StoreBrand], exports: [Mailer, StoreBrand] })
export class MailModule {}
