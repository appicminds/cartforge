import { STOREFRONT_STORES, type StorefrontStores } from "@cartforge/server-kit/host";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  Inject,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  PERMISSIONS,
  type DetailResponse,
  type QuestionList,
  type QuestionView,
  type StorefrontProductQuestions,
} from "@cartforge/types";
import {
  handleSchema,
  questionCreateSchema,
  questionListQuerySchema,
  questionUpdateSchema,
  storefrontQuestionSubmitSchema,
  storefrontQuestionsQuerySchema,
  type QuestionCreateInput,
  type QuestionListQuery,
  type QuestionUpdateInput,
  type StorefrontQuestionSubmitInput,
  type StorefrontQuestionsQuery,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, Public, RequirePermissions } from "@cartforge/server-kit/auth";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import type { AuthContext, StoreContext } from "@cartforge/server-kit/request-context";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { InvalidatesStorefront } from "@cartforge/server-kit/revalidation";
import { QuestionsService } from "./questions.service";
import type { ReviewActor } from "./reviews.service";

const uuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Question") });
const actor = (auth: AuthContext, store: StoreContext, req: Request): ReviewActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

/** Apps → Reviews → Questions (docs/APPS.md §6.12). */
@ApiTags("reviews")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("reviews")
@InvalidatesStorefront()
@Controller("reviews/questions")
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Questions, by tab (Pending, Answered, Hidden, All), with counts" })
  async list(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(questionListQuerySchema)) q: QuestionListQuery,
    @Req() req: Request,
  ): Promise<QuestionList & { request_id: string }> {
    return { ...(await this.questions.list(store.store_id, q)), request_id: String(req.id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiZodBody(questionCreateSchema)
  @ApiOperation({ summary: "Add a question (and its answer) to a product" })
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(questionCreateSchema)) body: QuestionCreateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<QuestionView>> {
    return {
      data: await this.questions.create(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "One question" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<QuestionView>> {
    return { data: await this.questions.get(store.store_id, id), request_id: String(req.id) };
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiZodBody(questionUpdateSchema)
  @ApiOperation({
    summary: "Answer (shows it and emails the asker the first time), edit, hide or show",
  })
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(questionUpdateSchema)) body: QuestionUpdateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<QuestionView>> {
    return {
      data: await this.questions.update(id, body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Delete a question" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.questions.remove(id, actor(auth, store, req));
  }
}

/** Questions on the product page (public; 404 when the app isn't installed). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class QuestionsStorefrontController {
  constructor(
    @Inject(STOREFRONT_STORES) private readonly storefront: StorefrontStores,
    private readonly questions: QuestionsService,
    private readonly limits: RateLimitService,
  ) {}

  @Get("products/:handle/questions")
  @ApiOperation({ summary: "A product's answered questions, newest answer first" })
  async forProduct(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("handle", new ZodValidationPipe(handleSchema)) handle: string,
    @Query(new ZodValidationPipe(storefrontQuestionsQuerySchema)) q: StorefrontQuestionsQuery,
  ): Promise<StorefrontProductQuestions & { request_id: string }> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    return {
      ...(await this.questions.forProduct(store.id, handle, q)),
      request_id: String(req.id),
    };
  }

  @Post("products/:handle/questions")
  @HttpCode(HttpStatus.CREATED)
  @ApiZodBody(storefrontQuestionSubmitSchema)
  @ApiHeader({ name: "X-Customer-Token", required: false })
  @ApiOperation({ summary: "Ask a question; it shows once the store answers" })
  async ask(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("handle", new ZodValidationPipe(handleSchema)) handle: string,
    @Body(new ZodValidationPipe(storefrontQuestionSubmitSchema))
    body: StorefrontQuestionSubmitInput,
  ): Promise<DetailResponse<{ status: "pending" }>> {
    res.setHeader("Cache-Control", "no-store");
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    // Storefront servers share an IP; they forward the shopper's.
    const ip = req.get("x-shopper-ip")?.slice(0, 64) || req.ip;
    await this.limits.hit(`question-form:${store.id}:${ip}`, 20, 3600);
    return {
      data: await this.questions.ask(store.id, handle, body, {
        customerToken: req.get("x-customer-token") ?? undefined,
        ip,
      }),
      request_id: String(req.id),
    };
  }
}
