# SATUS Conversor STEP (C++)
#   SATUS_Conversor_STEP : serviço local em segundo plano (ícone na bandeja no Windows); não carrega o OpenCASCADE
#   satus_motor          : conversão STEP -> malha SATUS com OpenCASCADE; roda por arquivo e termina
#
# Dependências (conda-forge): occt (variante novtk), cpp-httplib. Ver docs/DESENVOLVIMENTO.md.
cmake_minimum_required(VERSION 3.21)
# Release por padrão: no Windows o CMake assume Debug, e o executável Debug exige DLLs de depuração
# (MSVCP140D, VCRUNTIME140D, ucrtbased) que só existem em máquinas com o Visual Studio.
if(NOT DEFINED CMAKE_BUILD_TYPE OR CMAKE_BUILD_TYPE STREQUAL "")
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Tipo de compilação" FORCE)
endif()
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreadedDLL")   # runtime de distribuição (/MD), nunca o de depuração
project(satus_conversor VERSION 2.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(MSVC)
  add_compile_options(/utf-8 /W3 /EHsc /permissive-)
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS NOMINMAX WIN32_LEAN_AND_MEAN UNICODE _UNICODE)
endif()

find_package(Threads REQUIRED)
find_package(OpenCASCADE REQUIRED CONFIG)
find_path(HTTPLIB_INCLUDE_DIR httplib.h REQUIRED)

# recursos do Windows (ícone e versão) com caminhos absolutos
set(SATUS_SRC "${CMAKE_CURRENT_SOURCE_DIR}/src")
set(SATUS_ICONE "${CMAKE_CURRENT_SOURCE_DIR}/recursos/satus.ico")
configure_file(recursos/servico.rc.in "${CMAKE_CURRENT_BINARY_DIR}/servico.rc" @ONLY)
configure_file(recursos/motor.rc.in "${CMAKE_CURRENT_BINARY_DIR}/motor.rc" @ONLY)

# --- motor (OpenCASCADE) ---
add_executable(satus_motor src/motor.cpp src/conversao.cpp)
target_include_directories(satus_motor PRIVATE ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(satus_motor PRIVATE
  TKDESTEP TKXCAF TKLCAF TKCAF TKCDF TKXSBase TKDE TKMesh TKTopAlgo TKBRep TKGeomBase TKG3d TKG2d TKMath TKernel
  Threads::Threads)
if(WIN32)
  target_sources(satus_motor PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/motor.rc")
endif()

# --- serviço (sem OpenCASCADE: pouca memória parado) ---
add_executable(SATUS_Conversor_STEP src/servico.cpp src/processo.cpp src/registro.cpp src/bandeja.cpp)
target_include_directories(SATUS_Conversor_STEP PRIVATE ${HTTPLIB_INCLUDE_DIR})
target_link_libraries(SATUS_Conversor_STEP PRIVATE Threads::Threads)
if(WIN32)
  set_target_properties(SATUS_Conversor_STEP PROPERTIES WIN32_EXECUTABLE ON)
  target_sources(SATUS_Conversor_STEP PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/servico.rc")
  target_link_libraries(SATUS_Conversor_STEP PRIVATE ws2_32 shell32 user32)
  if(MSVC)
    target_link_options(SATUS_Conversor_STEP PRIVATE /ENTRY:mainCRTStartup)   # main() em programa sem console
  endif()
endif()

# --- instalação: executáveis + só as bibliotecas que eles usam ---
if(NOT WIN32)
  set_target_properties(satus_motor SATUS_Conversor_STEP PROPERTIES INSTALL_RPATH "$ORIGIN")   # Windows já procura na pasta do executável
endif()
install(TARGETS satus_motor SATUS_Conversor_STEP RUNTIME_DEPENDENCY_SET dependencias RUNTIME DESTINATION .)
set(PASTAS_DEPENDENCIAS "${OpenCASCADE_BINARY_DIR}" "${OpenCASCADE_LIBRARY_DIR}")
if(DEFINED ENV{CONDA_PREFIX})
  list(APPEND PASTAS_DEPENDENCIAS "$ENV{CONDA_PREFIX}/Library/bin" "$ENV{CONDA_PREFIX}/lib")
endif()
install(RUNTIME_DEPENDENCY_SET dependencias
  DESTINATION .
  DIRECTORIES ${PASTAS_DEPENDENCIAS}
  PRE_EXCLUDE_REGEXES "api-ms-.*" "ext-ms-.*" "^(ld-linux|libc|libm|libpthread|libdl|librt|libgcc_s|libstdc\\+\\+)\\..*"
  POST_EXCLUDE_REGEXES ".*[Ss][Yy][Ss][Tt][Ee][Mm]32/.*" ".*[Ss][Yy][Ss][Ww][Oo][Ww]64/.*" "^/lib/.*" "^/usr/lib/.*" "^/lib64/.*")
if(MSVC)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_DESTINATION .)
  include(InstallRequiredSystemLibraries)   # vcruntime/msvcp: roda sem o pacote redistribuível do Visual C++
endif()
