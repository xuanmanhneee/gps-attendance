import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  ApiError,
  AuthErrorCode,
  createHttpClient,
} from '@gps-attendance/shared';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('shared fetch HTTP client', () => {
  it('does not send a JSON content type for a bodyless DELETE request', async () => {
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (_input, init) => {
      requestInit = init;
      return Response.json({ success: true, data: null });
    };

    const client = createHttpClient('http://localhost');
    await client.delete<void>('/tags/1');

    assert.equal(new Headers(requestInit?.headers).has('content-type'), false);
    assert.equal(requestInit?.body, undefined);
  });

  it('keeps the JSON content type when a request has a body', async () => {
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (_input, init) => {
      requestInit = init;
      return Response.json({ success: true, data: null });
    };

    const client = createHttpClient('http://localhost');
    await client.post('/tags', { name: 'test' });

    assert.equal(
      new Headers(requestInit?.headers).get('content-type'),
      'application/json',
    );
    assert.equal(requestInit?.body, JSON.stringify({ name: 'test' }));
  });

  it('shows a safe sign-in message while retaining the technical API message', async () => {
    globalThis.fetch = async () =>
      Response.json(
        {
          success: false,
          code: AuthErrorCode.INVALID_CREDENTIALS,
          message: 'password hash comparison failed',
        },
        { status: 401 },
      );

    const client = createHttpClient('http://localhost');
    await assert.rejects(client.post('/v0/admin/auth/login', {}), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(
        error.message,
        'Tên đăng nhập hoặc mật khẩu không đúng. Vui lòng đăng nhập lại.',
      );
      assert.equal(error.technicalMessage, 'password hash comparison failed');
      return true;
    });
  });

  it('does not expose HTTP statuses or server messages for generic failures', async () => {
    const cases = [
      [
        400,
        'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
      ],
      [
        401,
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      ],
      [403, 'Bạn không có quyền thực hiện thao tác này.'],
      [
        404,
        'Không tìm thấy dữ liệu yêu cầu. Dữ liệu có thể đã được thay đổi hoặc xóa.',
      ],
      [408, 'Máy chủ phản hồi chậm. Vui lòng thử lại sau.'],
      [
        429,
        'Bạn đang thực hiện quá nhiều yêu cầu. Vui lòng chờ một chút rồi thử lại.',
      ],
      [503, 'Máy chủ hiện không khả dụng. Vui lòng thử lại sau.'],
    ] as const;

    for (const [status, expectedMessage] of cases) {
      globalThis.fetch = async () =>
        Response.json(
          {
            success: false,
            code: 'UNRECOGNIZED_SERVER_CODE',
            message: `Internal error ${status}: private detail`,
          },
          { status },
        );

      const client = createHttpClient('http://localhost');
      await assert.rejects(client.get('/resource'), (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, status);
        assert.equal(error.message, expectedMessage);
        assert.match(error.technicalMessage, /private detail/);
        assert.doesNotMatch(error.message, /\b(400|401|403|404|408|429|503)\b/);
        return true;
      });
    }
  });

  it('returns localized friendly messages for connection failures', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch http://private-api');
    };

    const client = createHttpClient('http://localhost');
    await assert.rejects(client.get('/resource'), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 0);
      assert.equal(
        error.message,
        'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
      );
      assert.match(error.technicalMessage, /private-api/);
      assert.doesNotMatch(error.message, /private-api|Failed to fetch/);
      return true;
    });
  });

  it('uses the dashboard locale for generic API errors', async () => {
    globalThis.fetch = async () =>
      Response.json(
        { success: false, code: 'UNRECOGNIZED_SERVER_CODE', message: 'raw' },
        { status: 403 },
      );

    const client = createHttpClient('http://localhost', undefined, undefined, undefined, {
      getLocale: () => 'en',
    });
    await assert.rejects(client.get('/resource'), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(
        error.message,
        'You do not have permission to perform this action.',
      );
      return true;
    });
  });
});
