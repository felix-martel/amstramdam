import { onBeforeUnmount, onMounted, ref } from "vue";

export function useBreakpoints() {
  const isMobile = ref(window.matchMedia("(max-width: 600px)").matches);
  const isNarrow = ref(window.matchMedia("(max-width: 800px)").matches);

  let mobileQuery: MediaQueryList | null = null;
  let narrowQuery: MediaQueryList | null = null;

  const onMobileChange = (e: MediaQueryListEvent) => {
    isMobile.value = e.matches;
  };
  const onNarrowChange = (e: MediaQueryListEvent) => {
    isNarrow.value = e.matches;
  };

  onMounted(() => {
    mobileQuery = window.matchMedia("(max-width: 600px)");
    narrowQuery = window.matchMedia("(max-width: 800px)");
    isMobile.value = mobileQuery.matches;
    isNarrow.value = narrowQuery.matches;
    mobileQuery.addEventListener("change", onMobileChange);
    narrowQuery.addEventListener("change", onNarrowChange);
  });

  onBeforeUnmount(() => {
    mobileQuery?.removeEventListener("change", onMobileChange);
    narrowQuery?.removeEventListener("change", onNarrowChange);
  });

  return { isMobile, isNarrow };
}
