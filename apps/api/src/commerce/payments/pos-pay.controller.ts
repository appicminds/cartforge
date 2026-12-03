import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { Public } from "../../auth/decorators";
import { PosPayService } from "./pos-pay.service";

const notFoundPage = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

/** Flat string parameters only (providers send form fields or a query string). */
function params(src: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!src || typeof src !== "object") return out;
  for (const [k, v] of Object.entries(src as Record<string, unknown>).slice(0, 60))
    if (typeof v === "string" && k.length <= 100) out[k] = v.slice(0, 4000);
  return out;
}

const send = (res: Response, html: string) => {
  res
    .status(200)
    .setHeader("Cache-Control", "private, no-store")
    .setHeader("Referrer-Policy", "no-referrer")
    .type("html")
    .send(html);
};

/**
 * The page a register's pay-by-phone QR opens on the customer's phone (POS-4), and where
 * the wallet sends them back. Plain HTML: it must work in any phone browser.
 */
@ApiTags("pos")
@Public()
@Controller("pos/pay")
export class PosPayPageController {
  constructor(private readonly pay: PosPayService) {}

  @Get(":id")
  @ApiOperation({ summary: "Pay-by-phone page opened from the register's QR (k = its secret)" })
  async page(
    @Param("id", notFoundPage) id: string,
    @Query("k") key: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.pay.page(id, typeof key === "string" ? key : undefined));
  }

  @Get(":id/return")
  @ApiOperation({ summary: "The wallet sent the customer back (query string)" })
  async returnedGet(
    @Param("id", notFoundPage) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.pay.returned(id, params(req.query)));
  }

  @Post(":id/return")
  @HttpCode(200)
  @ApiOperation({ summary: "The wallet sent the customer back (form post)" })
  async returnedPost(
    @Param("id", notFoundPage) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.pay.returned(id, { ...params(req.query), ...params(req.body) }));
  }
}
