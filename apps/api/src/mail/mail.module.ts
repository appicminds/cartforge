import { Global, Module } from "@nestjs/common";
import { EmailDomains } from "./email-domains";
import { Mailer } from "./mailer";
import { StoreBrand } from "./store-brand";
import { StoreEmailDomainService } from "./store-email-domain.service";

@Global()
@Module({
  providers: [Mailer, StoreBrand, EmailDomains, StoreEmailDomainService],
  exports: [Mailer, StoreBrand, EmailDomains, StoreEmailDomainService],
})
export class MailModule {}
