import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Cố định chiều cao html/body/#root cho Expo Router Web để ScrollView
 * và khung mobile 480px trong _layout.tsx không bị bung lệch trên desktop.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="vi">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: responsiveRootCss }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

const responsiveRootCss = `
html, body, #root {
  height: 100%;
  margin: 0;
  padding: 0;
  background-color: #EDF4EF;
}
#root {
  display: flex;
  flex: 1;
}
`;
