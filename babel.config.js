module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      // import.meta 를 빌드 타임에 치환 — web 번들에서 SyntaxError 방지
      ({ types: t }) => ({
        visitor: {
          MetaProperty(path) {
            if (
              path.node.meta.name === 'import' &&
              path.node.property.name === 'meta'
            ) {
              path.replaceWith(
                t.objectExpression([
                  t.objectProperty(
                    t.identifier('env'),
                    t.objectExpression([
                      t.objectProperty(
                        t.identifier('MODE'),
                        t.stringLiteral(process.env.NODE_ENV || 'production')
                      ),
                    ])
                  ),
                ])
              );
            }
          },
        },
      }),
    ],
  };
};
