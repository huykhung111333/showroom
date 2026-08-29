const DEVELOPMENT_RELEASE_NOTE = Object.freeze({
  id: "development-product-experience-demo-2026-08-29",
  title: "Bản phát hành Trải nghiệm sản phẩm — Bản demo",
  publishedAt: "2026-08-29T00:00:00.000Z",
  images: [],
  body: {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Mới" }],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Trải nghiệm xem sản phẩm 3D được mở rộng theo ngữ cảnh không gian." }],
      },
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Bổ sung lựa chọn phòng trưng bày và diện mạo không gian cho từng sản phẩm." }] }] },
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Cải thiện chuyển động vào cảnh, vùng an toàn camera và thao tác khám phá sản phẩm." }] }] },
        ],
      },
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Xem nhanh" }],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Bố cục xem nhanh được làm mới; các chỉ số hiển thị là Dữ liệu minh hoạ (demo), không phản ánh dữ liệu thực tế của sản phẩm." }],
      },
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Phạm vi" }],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Ghi chú này chỉ hiển thị ở môi trường phát triển để kiểm tra giao diện; không được phát hành ở môi trường chính thức." }],
      },
    ],
  },
});

export function withDevelopmentReleaseNote(notes) {
  const catalog = Array.isArray(notes) ? notes : [];
  if (!import.meta.env.DEV) return catalog;
  return [
    DEVELOPMENT_RELEASE_NOTE,
    ...catalog.filter((note) => note?.id !== DEVELOPMENT_RELEASE_NOTE.id),
  ];
}
