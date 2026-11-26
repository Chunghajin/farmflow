import { View, Text, TouchableOpacity } from 'react-native';
import { Semantic, Spacing } from '../../lib/theme';

const Iframe = 'iframe' as any;

export function PdfViewer({ html, onClose }: { html: string; onClose: () => void }) {
  return (
    <View style={{
      position: 'fixed' as any,
      top: 0, left: 0, right: 0, bottom: 0,
      zIndex: 9999,
      flexDirection: 'column',
      backgroundColor: '#f4f4f4',
    }}>
      <View style={{
        height: 52,
        backgroundColor: '#0a2e16',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: Spacing.s4,
      }}>
        <TouchableOpacity onPress={onClose} activeOpacity={0.75} style={{ paddingVertical: 8, paddingRight: 16 }}>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>← 앱으로</Text>
        </TouchableOpacity>
      </View>
      <Iframe
        srcDoc={html}
        style={{ flex: 1, width: '100%', border: 'none', height: 'calc(100vh - 52px)', display: 'block' }}
        title="문서 미리보기"
      />
    </View>
  );
}
